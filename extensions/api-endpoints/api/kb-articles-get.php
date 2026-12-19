<?php
/**
 * API File: Knowledge Base Article Get Endpoint
 *
 * Provides GET endpoint for retrieving a single FAQ article
 *
 * This file should be deployed to: /api/kb-articles-get.php
 * URL pattern: /api/kb-articles-get.php/{id}.json
 */

declare(strict_types=1);

require_once '../main.inc.php';
require_once INCLUDE_DIR . 'plugins/api-endpoints/lib/ApiBootstrap.php';

$bootstrap = ApiBootstrap::initialize();

$params = $bootstrap->parsePathInfo(
    '#^/(?P<id>\d+)\.(?P<format>json|xml)$#',
    'Invalid URL format. Expected: /api/kb-articles-get.php/{id}.json'
);

$bootstrap->requireMethod('GET');

$bootstrap->execute(function () use ($bootstrap, $params) {
    $controller = $bootstrap->getKnowledgeBaseController();
    return $controller->getArticle((int)$params['id']);
});
