param(
    [string]$Chrome = "$env:ProgramFiles\Google\Chrome\Application\chrome.exe"
)

$ErrorActionPreference = 'Stop'
$project = Split-Path -Parent $PSScriptRoot
$scratch = [System.IO.Directory]::CreateTempSubdirectory('planner-tests-').FullName

function Read-ChromeDom([string]$Page) {
    $url = [System.Uri]::new($Page).AbsoluteUri
    $output = Join-Path $scratch 'dom.html'
    $errors = Join-Path $scratch 'chrome.log'
    $profile = Join-Path $scratch 'profile'
    $chromeProcess = Start-Process -FilePath $Chrome -ArgumentList @(
        '--headless', '--disable-background-networking', '--dump-dom', '--window-size=1280,900',
        ('--user-data-dir="{0}"' -f $profile), $url
    ) -RedirectStandardOutput $output -RedirectStandardError $errors -WindowStyle Hidden -PassThru

    if (-not $chromeProcess.WaitForExit(25000)) {
        Stop-Process -Id $chromeProcess.Id -Force
        throw "Chrome timed out opening $url"
    }
    if ($chromeProcess.ExitCode -ne 0) {
        throw "Chrome failed opening $url. $(Get-Content -LiteralPath $errors -Raw)"
    }
    Get-Content -LiteralPath $output -Raw -Encoding UTF8
}

try {
    $page = Join-Path $project 'index.html'
    $before = Get-Date
    $dom = Read-ChromeDom $page
    $after = Get-Date
    $marked = [regex]::Matches($dom, 'aria-current="date"[^>]*>\s*<time datetime="([^"]+)"')
    $localDates = @($before.ToString('yyyy-MM-dd'), $after.ToString('yyyy-MM-dd'))
    if ($marked.Count -ne 1 -or $marked[0].Groups[1].Value -notin $localDates) {
        throw 'Opening index.html directly must mark the local date.'
    }
    $currentDate = [datetime]::ParseExact($marked[0].Groups[1].Value, 'yyyy-MM-dd',
        [cultureinfo]::InvariantCulture)
    $monthPrefix = $currentDate.ToString('yyyy-MM', [cultureinfo]::InvariantCulture)
    if ([regex]::Matches($dom, ('<time datetime="{0}-' -f $monthPrefix)).Count -ne
        [datetime]::DaysInMonth($currentDate.Year, $currentDate.Month)) {
        throw 'Opening index.html directly must show the entire current month.'
    }
    Write-Output 'PASS: index.html opens directly in Chrome and marks the local date'

    Copy-Item -LiteralPath (Join-Path $project 'script.js'), (Join-Path $project 'style.css'),
        (Join-Path $project 'advent.js'),
        (Join-Path $PSScriptRoot 'month.browser.js') -Destination $scratch
    $fixture = Join-Path $scratch 'month.html'
    $html = Get-Content -LiteralPath $page -Raw -Encoding UTF8
    $html.Replace('</head>', '<script src="month.browser.js"></script></head>') |
        Set-Content -LiteralPath $fixture -Encoding UTF8
    $dom = Read-ChromeDom $fixture
    if ($dom -notmatch 'data-result="passed"') {
        throw "Month navigation test failed. $([regex]::Match($dom, '<pre>(.*?)</pre>').Groups[1].Value)"
    }
    Write-Output 'PASS: full weeks, month navigation, December to January, leap year, and current day after midnight'

    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'events.browser.js') -Destination $scratch
    $fixture = Join-Path $scratch 'index.html'
    $eventHtml = $html.Replace('</head>', '<script src="events.browser.js"></script></head>')
    foreach ($phase in @('edit', 'reload')) {
        $eventHtml.Replace('<html lang="ru">', ('<html lang="ru" data-phase="{0}">' -f $phase)) |
            Set-Content -LiteralPath $fixture -Encoding UTF8
        $dom = Read-ChromeDom $fixture
        if ($dom -notmatch 'data-result="passed"') {
            throw "Event test failed ($phase). $([regex]::Match($dom, '<pre>(.*?)</pre>').Groups[1].Value)"
        }
    }
    Write-Output 'PASS: add, validate, sort, edit, cancel, delete, and reopen the same local file'

    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'move.browser.js') -Destination $scratch
    $fixture = Join-Path $scratch 'move.html'
    $moveHtml = $html.Replace('</head>', '<script src="move.browser.js"></script></head>')
    foreach ($phase in @('edit', 'reload')) {
        $moveHtml.Replace('<html lang="ru">', ('<html lang="ru" data-phase="{0}">' -f $phase)) |
            Set-Content -LiteralPath $fixture -Encoding UTF8
        $dom = Read-ChromeDom $fixture
        if ($dom -notmatch 'data-result="passed"') {
            throw "Move and storage test failed ($phase). $([regex]::Match($dom, '<pre>(.*?)</pre>').Groups[1].Value)"
        }
    }
    Write-Output 'PASS: move, cancel, reopen, unavailable storage, and failed writes for all four actions'

    node (Join-Path $PSScriptRoot 'acceptance.mjs') $Chrome $page
    if ($LASTEXITCODE -ne 0) { throw 'Offline and keyboard acceptance test failed.' }

    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'landing.browser.js') -Destination $scratch
    $landing = Get-Content -LiteralPath (Join-Path $project 'landing.html') -Raw -Encoding UTF8
    $fixture = Join-Path $scratch 'landing.html'
    $landing.Replace('</head>', '<script src="landing.browser.js"></script></head>') |
        Set-Content -LiteralPath $fixture -Encoding UTF8
    $dom = Read-ChromeDom $fixture
    if ($dom -notmatch 'data-result="passed"') {
        throw "Landing test failed. $([regex]::Match($dom, '<pre>(.*?)</pre>').Groups[1].Value)"
    }
    Write-Output 'PASS: family member selection, idea validation, and dictation result'

} finally {
    $scratchFiles = [System.IO.DirectoryInfo]::new($scratch)
    if ($scratchFiles.FullName -eq $scratch -and $scratchFiles.Name.StartsWith('planner-tests-') -and
        $scratchFiles.Parent.FullName -eq [System.IO.Path]::GetTempPath().TrimEnd('\')) {
        Remove-Item -LiteralPath $scratch -Recurse -Force
    }
}
