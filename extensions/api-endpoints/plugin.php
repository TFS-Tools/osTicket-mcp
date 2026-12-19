<?php

return array(
    'id' =>             'com.osticket:api-endpoints',
    'version' =>        '2.5.3',
    'name' =>           'API Endpoints',
    'author' =>         'Markus Michalski',
    'description' =>    'Extends osTicket API with additional endpoints and parameters: ticket creation with Markdown support, department selection, subticket functionality, Knowledge Base article management, filtered statistics analysis, bulk search/read, and API key permission introspection.',
    'url' =>            'https://github.com/TFS-Tools/osTicket-mcp/tree/main/extensions/api-endpoints',
    'plugin' =>         'class.ApiEndpointsPlugin.php:ApiEndpointsPlugin',
    'config' =>         'config.php:ApiEndpointsConfig'
);
