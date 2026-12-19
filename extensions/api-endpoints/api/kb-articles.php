<?php
/**
 * API File: Knowledge Base Article List Endpoint
 *
 * Provides GET endpoint for listing/searching FAQ articles
 *
 * This file should be deployed to: /api/kb-articles.php
 * URL pattern: /api/kb-articles.php?query=...&categoryId=...&limit=20
 */

declare(strict_types=1);

require_once '../main.inc.php';
require_once INCLUDE_DIR . 'plugins/api-endpoints/lib/ApiBootstrap.php';

$bootstrap = ApiBootstrap::initialize();

$bootstrap->parsePathInfo('#^/?(?:\.(?P<format>json|xml))?$#');
$bootstrap->requireMethod('GET');

$params = $bootstrap->parseQueryParams([
    'limit' => 20,
    'offset' => 0,
    'sort' => 'question',
]);

$bootstrap->execute(function () use ($bootstrap, $params) {
    $controller = $bootstrap->getKnowledgeBaseController();
    return $controller->listArticles($params);
});
