<?php
/**
 * API File: Knowledge Base Article Create Endpoint
 *
 * Provides POST endpoint for creating FAQ articles
 *
 * This file should be deployed to: /api/kb-articles-create.php
 * URL pattern: /api/kb-articles-create.php[.json|.xml]
 */

declare(strict_types=1);

require_once '../main.inc.php';
require_once INCLUDE_DIR . 'plugins/api-endpoints/lib/ApiBootstrap.php';

$bootstrap = ApiBootstrap::initialize();

$bootstrap->parsePathInfo('#^/?(?:\.(?P<format>json|xml))?$#');
$bootstrap->requireMethod('POST');

$data = $bootstrap->parseJsonBody(required: true);

$bootstrap->execute(function () use ($bootstrap, $data) {
    $controller = $bootstrap->getKnowledgeBaseController();
    return $controller->createArticle($data);
});
