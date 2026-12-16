<#
.SYNOPSIS
  Link the user's own skills into Dr. Claw's user skills directory (transport-adapt).

.DESCRIPTION
  Creates one directory junction per skill in the Dr. Claw user skills directory
  (DR_CLAW_USER_SKILLS_DIR, default ~/.dr-claw/skills) pointing at the original in
  ~/.agents/skills. Nothing is copied: edits to the originals show up in Dr. Claw.
  Existing entries are left alone. Run again after adding names to $Skills.

  Dr. Claw then links enabled skills into each project's .claude/.agents/.gemini/.cursor
  skill folders, so Claude Code, Codex and Gemini CLI all see them.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts\link-user-skills.ps1
  powershell -ExecutionPolicy Bypass -File scripts\link-user-skills.ps1 -WhatIf
#>
[CmdletBinding(SupportsShouldProcess = $true)]
param(
  [string]$SourceDir = (Join-Path $HOME '.agents\skills'),
  [string]$TargetDir = $(if ($env:DR_CLAW_USER_SKILLS_DIR) { $env:DR_CLAW_USER_SKILLS_DIR } else { Join-Path $HOME '.dr-claw\skills' })
)

# Skills named in skills/stage-skill-map.json and the transport templates, plus their dependencies.
# jiayao-perspective is left out on purpose: it is used only when the user names it.
$Skills = @(
  'academic-research-suite',
  'transport-academic-english',
  'nature-academic-search',
  'nature-literature-pipeline',
  'nature-paper-card',
  'nature-downloader',
  'nature-data',
  'nature-writing',
  'nature-polishing',
  'nature-figure',
  'nature-statistics',
  'nature-experiment-log',
  'nature-ref-verifier',
  'nature-citation',
  'nature-reviewer',
  'nature-response',
  'nature-paper2ppt',
  'nature-paper2word',
  'nature-shared',
  'humanizer',
  'grilling'
)

if (-not (Test-Path -LiteralPath $SourceDir)) {
  throw "Source skills directory not found: $SourceDir"
}
if (-not (Test-Path -LiteralPath $TargetDir)) {
  if ($PSCmdlet.ShouldProcess($TargetDir, 'Create directory')) {
    New-Item -ItemType Directory -Force -Path $TargetDir | Out-Null
  }
}

$created = 0; $skipped = 0; $missing = 0
foreach ($name in $Skills) {
  $src = Join-Path $SourceDir $name
  $dst = Join-Path $TargetDir $name
  if (-not (Test-Path -LiteralPath (Join-Path $src 'SKILL.md'))) {
    Write-Warning "Missing source skill: $src"
    $missing++
    continue
  }
  if (Test-Path -LiteralPath $dst) {
    $skipped++
    continue
  }
  if ($PSCmdlet.ShouldProcess($dst, "Junction -> $src")) {
    New-Item -ItemType Junction -Path $dst -Target $src | Out-Null
    $created++
  }
}

Write-Host "Linked: $created, already present: $skipped, missing: $missing. Target: $TargetDir"
