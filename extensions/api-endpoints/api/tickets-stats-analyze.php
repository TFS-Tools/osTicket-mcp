<?php
/**
 * API File: Ticket Statistics Analysis Endpoint
 *
 * Filtered statistics with extra groupings (status, topic, priority, month).
 *
 * Deploy to: /api/tickets-stats-analyze.php
 * GET or POST /api/tickets-stats-analyze.php[.json|.xml]
 */

declare(strict_types=1);

require_once '../main.inc.php';
require_once INCLUDE_DIR . 'plugins/api-endpoints/lib/ApiBootstrap.php';

$bootstrap = ApiBootstrap::initialize();
$bootstrap->parsePathInfo('#^/?(?:\.(?P<format>json|xml))?$#');
$bootstrap->requireMethod(['GET', 'POST']);

$params = $bootstrap->parseQueryAndJsonBody();

$bootstrap->execute(function () use ($bootstrap, $params) {
    $controller = $bootstrap->getController();
    return $controller->analyzeTicketStats($params);
});
