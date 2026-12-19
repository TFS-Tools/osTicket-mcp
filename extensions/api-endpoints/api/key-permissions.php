<?php
/**
 * API File: API key permissions
 *
 * GET /api/key-permissions.php[.json|.xml]
 *
 * Returns the permissions granted to the calling API key so MCP/agents
 * can hide tools the key must not use (especially delete).
 */

declare(strict_types=1);

require_once '../main.inc.php';
require_once INCLUDE_DIR . 'plugins/api-endpoints/lib/ApiBootstrap.php';

$bootstrap = ApiBootstrap::initialize();
$bootstrap->parsePathInfo('#^/?(?:\.(?P<format>json|xml))?$#');
$bootstrap->requireMethod('GET');

$bootstrap->execute(function () use ($bootstrap) {
    $controller = $bootstrap->getController();
    return $controller->getKeyPermissions();
});
