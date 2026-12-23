<?php

return [
    'invitation' => [
        'subject' => 'Votre compte SYCO',
        'greeting' => 'Bonjour :name,',
        'body' => 'Un compte SYCO vous a été créé par :organization. Choisissez votre mot de passe pour commencer.',
        'action' => 'Choisir mon mot de passe',
        'expiry' => 'Ce lien est valable 7 jours et ne sert qu\'une fois.',
    ],
    'reset' => [
        'subject' => 'Nouveau mot de passe SYCO',
        'greeting' => 'Bonjour :name,',
        'body' => 'Vous avez demandé un nouveau mot de passe. Si ce n\'est pas vous, ignorez ce message.',
        'action' => 'Choisir un nouveau mot de passe',
        'expiry' => 'Ce lien est valable 60 minutes et ne sert qu\'une fois.',
    ],
];
