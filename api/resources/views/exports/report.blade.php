@extends('exports.layout')
@section('content')
<h1>{{ $title }}</h1>
<table class="about">
@foreach ($about as $label => $value)<tr><th>{{ $label }}</th><td>{{ $value }}</td></tr>@endforeach
</table>
@foreach ($sections as $section)
<h2>{{ $section['title'] }}</h2>
{!! \App\Services\RichText::html($section['content']) !!}
@endforeach
@if ($photos)
<h2>{{ __('exports.photos') }}</h2>
@foreach ($photos as $photo)<div class="photo"><img src="{{ $photo['data'] }}" alt=""><p class="muted">{{ $photo['name'] }}</p></div>@endforeach
@endif
@if ($others)
<h2>{{ __('exports.other_files') }}</h2>
<ul>@foreach ($others as $name)<li>{{ $name }}</li>@endforeach</ul>
<p class="muted">{{ __('exports.other_files_hint') }}</p>
@endif
@if ($decisions)
<h2>{{ __('exports.validation') }}</h2>
@include('exports.table', ['columns' => __('exports.decision_columns'), 'rows' => $decisions])
@endif
@endsection
