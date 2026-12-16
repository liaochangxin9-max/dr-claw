#!/usr/bin/env python3
"""
Transportation & Public Transit Journals Paper Fetcher (OpenAlex Public API)
- Zero LLM token usage, no API key required.
- Fetches recent articles from core transportation / transit journals by ISSN,
  scores them locally by keyword relevance, recency, and citations, and writes
  the unified Dr. Claw NewsDashboard JSON output.
"""

import argparse
import json
import os
import ssl
import sys
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from scoring_utils import (  # noqa: E402
    SCORE_MAX,
    calculate_recency_score,
    calculate_recommendation_score,
    calculate_relevance_score,
)

try:
    import certifi
    CERTIFI_CA_BUNDLE = certifi.where()
except ImportError:
    CERTIFI_CA_BUNDLE = None

OPENALEX_WORKS_URL = "https://api.openalex.org/works"

DEFAULT_TRANSPORT_JOURNALS = [
    {"issn": "0041-1655", "name": "Transportation Science"},
    {"issn": "0965-8564", "name": "Transportation Research Part A"},
    {"issn": "0191-2615", "name": "Transportation Research Part B"},
    {"issn": "0968-090X", "name": "Transportation Research Part C"},
    {"issn": "1361-9209", "name": "Transportation Research Part D"},
    {"issn": "1366-5545", "name": "Transportation Research Part E"},
    {"issn": "1524-9050", "name": "IEEE T-ITS"},
    {"issn": "2324-9935", "name": "Transportmetrica A"},
    {"issn": "2168-0566", "name": "Transportmetrica B"},
    {"issn": "1866-749X", "name": "Public Transport"},
    {"issn": "1077-291X", "name": "Journal of Public Transportation"},
]


def build_ssl_context() -> ssl.SSLContext:
    if CERTIFI_CA_BUNDLE and os.path.exists(CERTIFI_CA_BUNDLE):
        return ssl.create_default_context(cafile=CERTIFI_CA_BUNDLE)
    return ssl.create_default_context()


def reconstruct_abstract(inverted_index: Optional[Dict[str, List[int]]]) -> str:
    if not isinstance(inverted_index, dict) or not inverted_index:
        return ""
    positions: List[tuple] = []
    for word, idxs in inverted_index.items():
        if not isinstance(word, str) or not isinstance(idxs, list):
            continue
        for pos in idxs:
            if isinstance(pos, int):
                positions.append((pos, word))
    if not positions:
        return ""
    positions.sort(key=lambda item: item[0])
    return " ".join(word for _, word in positions)


def parse_issns(raw_issns: Optional[str], config: Dict[str, Any]) -> List[str]:
    candidates: List[str] = []
    if raw_issns:
        candidates.extend(raw_issns.replace("\n", ",").split(","))
    elif isinstance(config.get("journals"), str) and config["journals"].strip():
        candidates.extend(config["journals"].replace("\n", ",").split(","))
    elif isinstance(config.get("journals"), list):
        for entry in config["journals"]:
            if isinstance(entry, str):
                candidates.append(entry)
            elif isinstance(entry, dict) and entry.get("issn"):
                candidates.append(str(entry["issn"]))
    else:
        candidates.extend(item["issn"] for item in DEFAULT_TRANSPORT_JOURNALS)

    cleaned: List[str] = []
    seen = set()
    for item in candidates:
        token = item.strip().split()[0].strip().upper()
        # Allow optional "ISSN | Name" or "0041-1655" lines
        token = token.rstrip("|,;:")
        if len(token) == 9 and token[4] == "-" and token not in seen:
            seen.add(token)
            cleaned.append(token)
    return cleaned or [item["issn"] for item in DEFAULT_TRANSPORT_JOURNALS]


def fetch_openalex_works(issns: List[str], lookback_days: int, max_results: int) -> List[Dict[str, Any]]:
    since_date = (datetime.now(timezone.utc) - timedelta(days=max(1, lookback_days))).strftime("%Y-%m-%d")
    issn_filter = "|".join(issns)
    per_page = min(100, max(20, max_results))
    works: List[Dict[str, Any]] = []
    pages = max(1, min(3, (max_results + per_page - 1) // per_page))
    ctx = build_ssl_context()

    for page in range(1, pages + 1):
        params = {
            "filter": f"primary_location.source.issn:{issn_filter},from_publication_date:{since_date},type:article",
            "sort": "publication_date:desc",
            "per-page": str(per_page),
            "page": str(page),
            "select": "id,doi,title,publication_date,authorships,abstract_inverted_index,cited_by_count,primary_location,open_access",
        }
        url = f"{OPENALEX_WORKS_URL}?{urllib.parse.urlencode(params)}"
        req = urllib.request.Request(
            url,
            headers={
                "User-Agent": "DrClawTransportFeed/1.0 (https://github.com/liaochangxin9-max/dr-claw)",
                "Accept": "application/json",
            },
        )
        with urllib.request.urlopen(req, timeout=30, context=ctx) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
        batch = payload.get("results") or []
        if not batch:
            break
        works.extend(batch)
        if len(works) >= max_results or len(batch) < per_page:
            break
    return works[:max_results]


def normalize_and_score(
    works: List[Dict[str, Any]],
    research_domains: Dict[str, Any],
    top_n: int,
) -> List[Dict[str, Any]]:
    scored: List[Dict[str, Any]] = []
    seen_titles = set()

    for work in works:
        title = str(work.get("title") or "").strip()
        if not title:
            continue
        title_key = title.lower()
        if title_key in seen_titles:
            continue
        seen_titles.add(title_key)

        abstract = reconstruct_abstract(work.get("abstract_inverted_index"))
        published = str(work.get("publication_date") or "").strip()
        primary_loc = work.get("primary_location") or {}
        source_obj = primary_loc.get("source") or {}
        journal_name = str(source_obj.get("display_name") or "Transportation Journal").strip()

        authorships = work.get("authorships") or []
        author_names = [
            str(a.get("author", {}).get("display_name", "")).strip()
            for a in authorships[:8]
            if isinstance(a, dict)
        ]
        author_names = [name for name in author_names if name]
        authors_str = ", ".join(author_names)
        if len(authorships) > 8:
            authors_str += " et al."

        doi = work.get("doi")
        landing = primary_loc.get("landing_page_url")
        link = str(doi or landing or work.get("id") or "").strip()
        oa = work.get("open_access") or {}
        pdf_link = str(primary_loc.get("pdf_url") or oa.get("oa_url") or "").strip() or None
        citations = int(work.get("cited_by_count") or 0)

        categories = [journal_name]

        if research_domains:
            rel_score, matched_domain, matched_keywords = calculate_relevance_score(
                {"title": title, "abstract": abstract, "categories": categories},
                research_domains,
                [],
            )
            rel_score = min(SCORE_MAX, float(rel_score))
        else:
            rel_score, matched_domain, matched_keywords = 7.0, journal_name, []

        pub_dt = None
        if published:
            try:
                pub_dt = datetime.strptime(published[:10], "%Y-%m-%d").replace(tzinfo=timezone.utc)
            except ValueError:
                pub_dt = None
        rec_score = calculate_recency_score(pub_dt) if pub_dt else 5.0
        pop_score = min(SCORE_MAX, round(1.5 + min(1.5, citations * 0.15), 2))
        qual_score = min(SCORE_MAX, 2.5 if abstract else 1.8)
        final_score = calculate_recommendation_score(rel_score, rec_score, pop_score, qual_score)

        scored.append({
            "id": str(work.get("id") or link or title_key),
            "title": title,
            "authors": authors_str or "Unknown",
            "abstract": abstract or f"Published in {journal_name}. Open the DOI link to read the full article.",
            "published": published,
            "categories": categories,
            "relevance_score": round(rel_score, 1),
            "recency_score": round(rec_score, 1),
            "popularity_score": round(pop_score, 1),
            "quality_score": round(qual_score, 1),
            "final_score": round(final_score, 1),
            "matched_domain": matched_domain or journal_name,
            "matched_keywords": matched_keywords,
            "link": link,
            "pdf_link": pdf_link,
            "source": "transport_journals",
            "engagement": {"likes": citations},
        })

    scored.sort(key=lambda item: (item["final_score"], item["published"]), reverse=True)
    return scored[: max(1, top_n)]


def main() -> int:
    parser = argparse.ArgumentParser(description="Fetch latest transportation & transit journal articles via OpenAlex.")
    parser.add_argument("--config", type=str, default=None, help="Path to JSON config file")
    parser.add_argument("--output", type=str, required=True, help="Output JSON results path")
    parser.add_argument("--top-n", type=int, default=15, help="Number of top papers to keep")
    parser.add_argument("--lookback-days", type=int, default=90, help="Days to look back from today")
    parser.add_argument("--max-results", type=int, default=150, help="Maximum OpenAlex works to scan")
    parser.add_argument("--issns", type=str, default=None, help="Comma-separated journal ISSNs")
    args = parser.parse_args()

    config: Dict[str, Any] = {}
    if args.config and os.path.exists(args.config):
        with open(args.config, "r", encoding="utf-8") as fh:
            config = json.load(fh)

    research_domains = config.get("research_domains") or {}
    issns = parse_issns(args.issns, config)
    lookback_days = int(config.get("lookback_days") or args.lookback_days)
    max_results = int(config.get("max_results") or args.max_results)

    print(f"[transport_journals] Querying OpenAlex across {len(issns)} journals (last {lookback_days} days)...", flush=True)
    works = fetch_openalex_works(issns, lookback_days, max_results)
    print(f"[transport_journals] Fetched {len(works)} candidate articles; scoring locally (0 LLM tokens)...", flush=True)

    top_papers = normalize_and_score(works, research_domains, args.top_n)
    payload = {
        "search_date": datetime.now(timezone.utc).isoformat(),
        "total_found": len(works),
        "total_filtered": len(top_papers),
        "top_papers": top_papers,
    }

    out_path = Path(args.output)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    with open(out_path, "w", encoding="utf-8") as fh:
        json.dump(payload, fh, ensure_ascii=False, indent=2)

    print(f"[transport_journals] Saved {len(top_papers)} scored articles to {out_path}", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
