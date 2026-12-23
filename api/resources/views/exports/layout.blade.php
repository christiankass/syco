<!doctype html>
<html lang="{{ app()->getLocale() }}">
<head>
<meta charset="utf-8">
<title>{{ $title }}</title>
<style>
@page { margin: 18mm 16mm 20mm; }
body { font-family: "DejaVu Sans"; font-size: 9.5pt; line-height: 1.45; color: #344054; margin: 0; }
h1, h2, h3 { color: #101828; line-height: 1.3; page-break-after: avoid; }
h1 { font-size: 17pt; margin: 2mm 0 1mm; }
h2 { font-size: 11.5pt; margin: 6mm 0 1.5mm; }
h3 { font-size: 10pt; margin: 2mm 0 1mm; }
p { margin: 0 0 2mm; }
ul, ol { margin: 0 0 2mm; padding-left: 6mm; }
.head { border-bottom: 1.5pt solid #0A58CA; padding-bottom: 2mm; color: #0A58CA; font-weight: bold; }
.muted { color: #475467; font-size: 8.5pt; }
table { width: 100%; border-collapse: collapse; font-size: 8.5pt; }
.wide table { font-size: 7.5pt; line-height: 1.2; }
.wide td { padding-top: 1mm; padding-bottom: 1mm; }
th, td { text-align: left; vertical-align: top; padding: 1.4mm 2mm; border-bottom: .5pt solid #D0D5DD; }
thead th { background: #EEF4FF; color: #08468F; }
tr, .whole { page-break-inside: avoid; }
.about th { width: 45mm; color: #475467; font-weight: normal; }
.about td { color: #101828; }
.number { text-align: right; }
.photo { page-break-inside: avoid; margin: 0 0 4mm; }
.photo img { max-width: 160mm; max-height: 110mm; }
.foot { position: fixed; bottom: -12mm; left: 0; font-size: 7.5pt; color: #475467; }
</style>
</head>
<body @class(['wide' => isset($tables)])>
<div class="foot">{{ $by }}</div>
<div class="head">SYCO · {{ $organization }}</div>
@yield('content')
</body>
</html>
