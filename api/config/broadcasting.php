<?php

return [
    'default' => env('BROADCAST_CONNECTION', 'null'),

    'connections' => [
        // L'API joint Reverb par le réseau privé. Les navigateurs et téléphones passent par Nginx (/app).
        'reverb' => [
            'driver' => 'reverb',
            'key' => env('REVERB_APP_KEY'),
            'secret' => env('REVERB_APP_SECRET'),
            'app_id' => env('REVERB_APP_ID'),
            'options' => [
                'host' => env('REVERB_HOST'),
                'port' => env('REVERB_PORT', 8080),
                'scheme' => env('REVERB_SCHEME', 'http'),
                'useTLS' => env('REVERB_SCHEME', 'http') === 'https',
            ],
            'client_options' => ['timeout' => 3, 'connect_timeout' => 1],
        ],

        'null' => ['driver' => 'null'],
    ],
];
