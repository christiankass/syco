<?php

// Serveur WebSocket : php artisan reverb:start. Il ne transporte que des signaux, jamais le texte d'un message.
return [
    'default' => 'reverb',

    'servers' => [
        'reverb' => [
            'host' => env('REVERB_SERVER_HOST', '0.0.0.0'),
            'port' => env('REVERB_SERVER_PORT', 8080),
            'path' => '',
            'hostname' => env('REVERB_HOST'),
            'options' => ['tls' => []],
            'max_request_size' => 10_000,
            'scaling' => ['enabled' => false],
            'pulse_ingest_interval' => 15,
            'telescope_ingest_interval' => 15,
        ],
    ],

    'apps' => [
        'provider' => 'config',
        'apps' => [[
            'key' => env('REVERB_APP_KEY'),
            'secret' => env('REVERB_APP_SECRET'),
            'app_id' => env('REVERB_APP_ID'),
            'options' => ['host' => env('REVERB_HOST'), 'port' => env('REVERB_PORT', 8080), 'scheme' => env('REVERB_SCHEME', 'http'), 'useTLS' => false],
            'allowed_origins' => ['*'],   // les téléphones n'envoient pas d'origine ; l'accès est contrôlé à l'abonnement
            'ping_interval' => 60,
            'activity_timeout' => 30,
            'max_message_size' => 10_000,
            'accept_client_events_from' => 'none',
        ]],
    ],
];
