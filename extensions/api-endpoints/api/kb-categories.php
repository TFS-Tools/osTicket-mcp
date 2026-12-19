<?php
/**
 * API File: Knowledge Base Category List Endpoint
 *
 * Provides GET endpoint for listing FAQ categories (needed to create articles)
 *
 * This file should be deployed to: /api/kb-categories.php
 * URL pattern: /api/kb-categories.php[.json|.xml]
 */

declare(strict_types=1);

require_once '../main.inc.php';
require_once INCLUDE_DIR . 'plugins/api-endpoints/lib/ApiBootstrap.php';

$bootstrap = ApiBootstrap::initialize();

$bootstrap->parsePathInfo('#^/?(?:\.(?P<format>json|xml))?$#');
$bootstrap->requireMethod('GET');

$bootstrap->execute(function () use ($bootstrap) {
    $controller = $bootstrap->getKnowledgeBaseController();
    return $controller->listCategories();
});
