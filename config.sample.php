<?php
return [
    'data_path' => __DIR__ . '/data',
    'teams_path' => __DIR__ . '/data/teams',
    'lobbies_path' => __DIR__ . '/data/lobbies',
    'questions_path' => __DIR__ . '/questions/questions.json',
    'custom_questions_path' => __DIR__ . '/questions/custom',
    'default_depth' => 3,
    'default_timer_seconds' => 0,
    'round_timer_options' => [0, 60, 120, 180],
    'admin_password' => 'change-me-admin',
    'question_pools' => [
        'basic' => [
            'label' => 'Standard',
            'path' => __DIR__ . '/questions/questions.json',
            'default' => true,
        ],
        'spicy' => [
            'label' => 'Spicy',
            'path' => __DIR__ . '/questions/spicy.json',
            'default' => false,
        ],
        'university' => [
            'label' => 'Universität',
            'path' => __DIR__ . '/questions/university.json',
            'default' => false,
        ],
        'couples' => [
            'label' => 'Couples',
            'path' => __DIR__ . '/questions/couples.json',
            'default' => false,
        ],
        'juicy' => [
            'label' => 'Juicy',
            'path' => __DIR__ . '/questions/juicy.json',
            'default' => false,
        ],
        'beziehung' => [
            'label' => 'Beziehung & Freundschaft',
            'path' => __DIR__ . '/questions/beziehung.json',
            'default' => false,
        ],
        'alltag' => [
            'label' => 'Alltag & Macken',
            'path' => __DIR__ . '/questions/alltag.json',
            'default' => false,
        ],
        'kindheit' => [
            'label' => 'Kindheit',
            'path' => __DIR__ . '/questions/kindheit.json',
            'default' => false,
        ],
        'jugend' => [
            'label' => 'Jugend',
            'path' => __DIR__ . '/questions/jugend.json',
            'default' => false,
        ],
        'essen_reisen' => [
            'label' => 'Essen & Reisen',
            'path' => __DIR__ . '/questions/essen_reisen.json',
            'default' => false,
        ],
        'arbeit_geld' => [
            'label' => 'Arbeit & Geld',
            'path' => __DIR__ . '/questions/arbeit_geld.json',
            'default' => false,
        ],
    ],
    'openai' => [
        'api_key' => '',
        'model' => 'gpt-4o-mini',
        'rate_limit_seconds' => 30,
    ],
];
