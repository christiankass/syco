@extends('exports.layout')
@section('content')
<h1>{{ $title }}</h1>
<p class="muted">{{ $subtitle }}</p>
@foreach ($tables as $table)
@if (count($tables) > 1)<h2>{{ $table['title'] }}</h2>@endif
@include('exports.table', $table)
@endforeach
@endsection
