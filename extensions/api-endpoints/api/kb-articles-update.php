<?php
/**
 * API File: Knowledge Base Article Update Endpoint
 *
 * Provides PATCH/PUT endpoint for updating FAQ articles
 *
 * This file should be deployed to: /api/kb-articles-update.php
 * URL pattern: /api/kb-articles-update.php/{id}.json
 */

declare(strict_types=1);

require_once '../main.inc.php';
require_once INCLUDE_DIR . 'plugins/api-endpoints/lib/ApiBootstrap.php';

$bootstrap = ApiBootstrap::initialize();

$params = $bootstrap->parsePathInfo(
    '#^/(?P<id>\d+)\.(?P<format>json|xml)$#',
    'Invalid URL format. Expected: /api/kb-articles-update.php/{id}.json'
);

$bootstrap->requireMethod(['PATCH', 'PUT']);
$data = $bootstrap->parseJsonBody(required: true);

$bootstrap->execute(function () use ($bootstrap, $params, $data) {
    $controller = $bootstrap->getKnowledgeBaseController();
    return $controller->updateArticle((int)$params['id'], $data);
});
