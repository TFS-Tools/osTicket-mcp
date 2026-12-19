<?php
/**
 * API File: Knowledge Base Article Delete Endpoint
 *
 * Provides DELETE endpoint for permanently removing FAQ articles
 *
 * This file should be deployed to: /api/kb-articles-delete.php
 * URL pattern: /api/kb-articles-delete.php/{id}.json
 */

declare(strict_types=1);

require_once '../main.inc.php';
require_once INCLUDE_DIR . 'plugins/api-endpoints/lib/ApiBootstrap.php';

$bootstrap = ApiBootstrap::initialize();

$params = $bootstrap->parsePathInfo(
    '#^/(?P<id>\d+)\.(?P<format>json|xml)$#',
    'Invalid URL format. Expected: /api/kb-articles-delete.php/{id}.json'
);

$bootstrap->requireMethod('DELETE');

$bootstrap->execute(function () use ($bootstrap, $params) {
    $controller = $bootstrap->getKnowledgeBaseController();
    return $controller->deleteArticle((int)$params['id']);
});
