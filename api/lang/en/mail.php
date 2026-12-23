<?php

return [
    'invitation' => [
        'subject' => 'Your SYCO account',
        'greeting' => 'Hello :name,',
        'body' => ':organization created a SYCO account for you. Choose your password to get started.',
        'action' => 'Choose my password',
        'expiry' => 'This link is valid for 7 days and works once.',
    ],
    'reset' => [
        'subject' => 'New SYCO password',
        'greeting' => 'Hello :name,',
        'body' => 'You asked for a new password. If it was not you, ignore this message.',
        'action' => 'Choose a new password',
        'expiry' => 'This link is valid for 60 minutes and works once.',
    ],
];
