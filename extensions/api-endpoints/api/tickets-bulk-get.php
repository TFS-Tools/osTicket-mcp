<?php
/**
 * API File: Bulk Ticket Read Endpoint
 *
 * Mass-read full ticket details (same payload as GET tickets-get).
 *
 * Deploy to: /api/tickets-bulk-get.php
 * POST /api/tickets-bulk-get.php[.json|.xml]
 * Body: { "numbers": ["680284", ...] }  (max 50)
 */

declare(strict_types=1);

require_once '../main.inc.php';
require_once INCLUDE_DIR . 'plugins/api-endpoints/lib/ApiBootstrap.php';

$bootstrap = ApiBootstrap::initialize();
$bootstrap->parsePathInfo('#^/?(?:\.(?P<format>json|xml))?$#');
$bootstrap->requireMethod('POST');

$params = $bootstrap->parseJsonBody(true);

$bootstrap->execute(function () use ($bootstrap, $params) {
    $controller = $bootstrap->getController();
    return $controller->getTicketsBulk($params);
});
