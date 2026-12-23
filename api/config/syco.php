<?php

return [
    // Schéma de référence, exécuté par la première migration
    'schema_path' => env('SYCO_SCHEMA_PATH', base_path('../database')),

    'frontend_url' => rtrim((string) env('FRONTEND_URL', 'http://localhost:3000'), '/'),

    'token_days' => 30,

    // Rôles qui doivent activer le second facteur avant d'accéder aux données
    'two_factor_roles' => ['cousp_admin', 'coordinator', 'partner_admin'],

    'media' => [
        // Morceaux reçus, avant vérification. Ce dossier est partagé entre le serveur web et les tâches.
        'incoming' => env('MEDIA_INCOMING', storage_path('app/incoming')),
        // Adresse de ClamAV (tcp://clamav:3310), ou « off ». Obligatoire en production.
        'antivirus' => env('ANTIVIRUS', env('APP_ENV') === 'production' ? null : 'off'),
    ],

    // Alertes sur les téléphones. Vide : elles n'arrivent que dans l'application ouverte.
    'push' => [
        'firebase_credentials' => env('FIREBASE_CREDENTIALS'),   // fichier JSON du compte de service
        'apns' => [
            'key' => env('APNS_KEY'),                            // fichier .p8
            'key_id' => env('APNS_KEY_ID'),
            'team_id' => env('APNS_TEAM_ID'),
            'topic' => env('APNS_TOPIC', 'cd.cousp.syco'),
            'host' => env('APNS_HOST', 'api.push.apple.com'),    // api.sandbox.push.apple.com pour une version de développement
        ],
    ],

    'settings' => [
        'report_deadline' => '18:00',
        'reminder_time' => '17:00',
        'max_file_mb' => 25,
        'archive_after_days' => null,
        'retention_years' => null,
    ],
];
