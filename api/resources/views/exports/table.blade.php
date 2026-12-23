{{-- Un petit tableau ne se coupe pas entre deux pages. Les colonnes de nombres s'alignent à droite, en-tête compris --}}
@php
    $rows = is_array($rows) ? $rows : iterator_to_array($rows, false);
    $number = fn ($cell) => is_int($cell) || is_float($cell);
    $decimal = app()->getLocale() === 'fr' ? ',' : '.';
@endphp
<table @class(['whole' => count($rows) <= 12])>
<thead><tr>@foreach ($columns as $i => $column)<th @class(['number' => $number($rows[0][$i] ?? null)])>{{ $column }}</th>@endforeach</tr></thead>
<tbody>
@foreach ($rows as $row)
<tr>@foreach ($row as $cell)<td @class(['number' => $number($cell)])>{!! nl2br(e(match (true) {
    $cell instanceof \Carbon\CarbonInterface => $cell->format($cell->isStartOfDay() ? 'd/m/Y' : 'd/m/Y H:i'),
    is_float($cell) => number_format($cell, 1, $decimal, ' '),
    $cell === null || $cell === '' => '–',
    default => $cell,
})) !!}</td>@endforeach</tr>
@endforeach
</tbody>
</table>
