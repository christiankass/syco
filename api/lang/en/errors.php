<?php

return [
    'UNAUTHENTICATED' => 'Please sign in',
    'INVALID_CREDENTIALS' => 'Wrong email address, password or code',
    'ACCOUNT_SUSPENDED' => 'Account suspended. Contact your administrator.',
    'DEVICE_REVOKED' => 'This device has been revoked',
    'FORBIDDEN' => 'Action not allowed',
    'TWO_FACTOR_REQUIRED' => 'Turn on two-factor authentication to continue',
    'NOT_FOUND' => 'Item not found',
    'METHOD_NOT_ALLOWED' => 'Method not allowed',
    'ALREADY_EXISTS' => 'This item already exists',
    'IN_USE' => 'This item is still in use',
    'CHUNK_TOO_LARGE' => 'Upload too large',
    'CSRF_MISMATCH' => 'Session expired. Reload the page.',
    'VALIDATION_FAILED' => 'Some information is incorrect',
    'TOO_MANY_REQUESTS' => 'Too many attempts. Try again later.',
    'MAINTENANCE' => 'Service under maintenance',
    'HTTP_ERROR' => 'Request refused',
    'SERVER_ERROR' => 'Server error. Try again later.',
    'detail' => [
        'own_account' => 'Another administrator must change your account.',
        'higher_rights' => 'This account or role has more rights than you.',
        'shared_identity' => 'This person also belongs to another organization. Only COUSP can change their identity.',
        'existing_account' => 'An account already uses this address. Only COUSP can add it to another organization.',
        'browser_only' => 'This sign-in is for the website only.',
        'coordinator_active' => 'The coordinating organization cannot be deactivated.',
    ],
];
