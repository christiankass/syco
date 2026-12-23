<?php

return [
    'UNAUTHENTICATED' => 'Connexion nécessaire',
    'INVALID_CREDENTIALS' => 'Adresse e-mail, mot de passe ou code incorrect',
    'ACCOUNT_SUSPENDED' => 'Compte suspendu. Contactez votre administrateur.',
    'DEVICE_REVOKED' => 'Cet appareil a été révoqué',
    'FORBIDDEN' => 'Action non autorisée',
    'TWO_FACTOR_REQUIRED' => 'Activez le second facteur pour continuer',
    'NOT_FOUND' => 'Élément introuvable',
    'METHOD_NOT_ALLOWED' => 'Méthode non autorisée',
    'ALREADY_EXISTS' => 'Cet élément existe déjà',
    'IN_USE' => 'Cet élément est encore utilisé',
    'CHUNK_TOO_LARGE' => 'Envoi trop volumineux',
    'CSRF_MISMATCH' => 'Session expirée. Rechargez la page.',
    'VALIDATION_FAILED' => 'Certaines informations sont incorrectes',
    'TOO_MANY_REQUESTS' => 'Trop de tentatives. Réessayez plus tard.',
    'MAINTENANCE' => 'Service en maintenance',
    'HTTP_ERROR' => 'Demande refusée',
    'SERVER_ERROR' => 'Erreur du serveur. Réessayez plus tard.',
    'detail' => [
        'own_account' => 'Un autre administrateur doit modifier votre compte.',
        'higher_rights' => 'Ce compte ou ce rôle a plus de droits que vous.',
        'shared_identity' => 'Cette personne appartient aussi à une autre organisation. Seul le COUSP peut modifier son identité.',
        'existing_account' => 'Un compte utilise déjà cette adresse. Seul le COUSP peut le rattacher à une autre organisation.',
        'browser_only' => 'Cette connexion est réservée au site web.',
        'coordinator_active' => 'L\'organisation coordinatrice ne peut pas être désactivée.',
    ],
];
