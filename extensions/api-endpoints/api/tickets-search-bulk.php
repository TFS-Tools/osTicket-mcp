<?php
/**
 * API File: Bulk Ticket Search Endpoint
 *
 * Mass-search ticket summaries. Default limit 100, max 500, with offset.
 *
 * Deploy to: /api/tickets-search-bulk.php
 * GET or POST /api/tickets-search-bulk.php[.json|.xml]
 */

declare(strict_types=1);

require_once '../main.inc.php';
require_once INCLUDE_DIR . 'plugins/api-endpoints/lib/ApiBootstrap.php';

$bootstrap = ApiBootstrap::initialize();
$bootstrap->parsePathInfo('#^/?(?:\.(?P<format>json|xml))?$#');
$bootstrap->requireMethod(['GET', 'POST']);

$params = $bootstrap->parseQueryAndJsonBody([
    'limit' => 100,
    'offset' => 0,
    'sort' => 'created',
]);

$bootstrap->execute(function () use ($bootstrap, $params) {
    $controller = $bootstrap->getController();
    return $controller->searchTicketsBulk($params);
});
