<?php

use PHPUnit\Framework\TestCase;

require_once __DIR__ . '/../../controllers/ExtendedTicketApiController.php';

/**
 * Integration tests for analyze / bulk-search / bulk-get endpoints.
 */
class BulkTicketEndpointTest extends TestCase
{
    protected function setUp(): void
    {
        Ticket::$mockData = [];
        Ticket::$mockDataByNumber = [];
        API::$mockData = [];
        Dept::$mockData = [];
        Topic::$mockData = [];
        Priority::$mockData = [];
        TicketStatus::$mockData = [];
        Staff::$mockData = [];
        Team::$mockData = [];
        SLA::$mockData = [];
    }

    private function setupCatalog(): void
    {
        Dept::$mockData[1] = new Dept(['id' => 1, 'name' => 'Support', 'active' => true]);
        Dept::$mockData[2] = new Dept(['id' => 2, 'name' => 'Sales', 'active' => true]);
        TicketStatus::$mockData[1] = new TicketStatus(['id' => 1, 'name' => 'Open']);
        TicketStatus::$mockData[2] = new TicketStatus(['id' => 2, 'name' => 'Closed']);
        Topic::$mockData[1] = new Topic(['id' => 1, 'name' => 'General', 'active' => true]);
        Topic::$mockData[2] = new Topic(['id' => 2, 'name' => 'Billing', 'active' => true]);
        Priority::$mockData[2] = new Priority(['id' => 2, 'name' => 'Normal']);
        Staff::$mockData[1] = new Staff(['id' => 1, 'name' => 'John Doe', 'active' => true]);
    }

    private function setupApiKey(array $permissions): void
    {
        API::$mockData['test-key'] = new API(array_merge(['key' => 'test-api-key'], $permissions));
    }

    private function createTestTicket(array $overrides = []): Ticket
    {
        static $counter = 1;

        $defaults = [
            'id' => $counter,
            'number' => sprintf('%06d', $counter),
            'subject' => "Test Ticket {$counter}",
            'dept_id' => 1,
            'status_id' => 1,
            'priority_id' => 2,
            'topic_id' => 1,
            'created' => date('Y-m-d H:i:s', strtotime("-{$counter} days")),
            'updated' => date('Y-m-d H:i:s', strtotime("-{$counter} hours")),
        ];

        $data = array_merge($defaults, $overrides);
        if (!isset($data['dept']) && isset(Dept::$mockData[$data['dept_id'] ?? 0])) {
            $data['dept'] = Dept::$mockData[$data['dept_id']];
        }
        if (!isset($data['status']) && isset(TicketStatus::$mockData[$data['status_id'] ?? 0])) {
            $data['status'] = TicketStatus::$mockData[$data['status_id']];
        }
        if (!isset($data['topic']) && isset(Topic::$mockData[$data['topic_id'] ?? 0])) {
            $data['topic'] = Topic::$mockData[$data['topic_id']];
        }
        if (!isset($data['priority']) && isset(Priority::$mockData[$data['priority_id'] ?? 0])) {
            $data['priority'] = Priority::$mockData[$data['priority_id']];
        }
        if (!isset($data['staff']) && isset($data['staff_id']) && isset(Staff::$mockData[$data['staff_id']])) {
            $data['staff'] = Staff::$mockData[$data['staff_id']];
        }
        $ticket = new Ticket($data);
        Ticket::$mockData[$ticket->getId()] = $ticket;
        Ticket::$mockDataByNumber[$ticket->getNumber()] = $ticket;
        $counter++;
        return $ticket;
    }

    private function controller(): ExtendedTicketApiController
    {
        return new ExtendedTicketApiController();
    }

    public function testAnalyzeStatsReturnsGroupingsAndFilters(): void
    {
        $this->setupApiKey(['can_analyze_stats' => true]);
        $this->setupCatalog();
        $this->createTestTicket(['subject' => 'VPN login']);
        $this->createTestTicket([
            'status_id' => 2,
            'closed' => date('Y-m-d H:i:s'),
            'dept_id' => 2,
            'topic_id' => 2,
            'staff_id' => 1,
        ]);

        $result = $this->controller()->analyzeTicketStats(['query' => 'VPN']);

        $this->assertSame(1, $result['total']);
        $this->assertSame(1, $result['open']);
        $this->assertArrayHasKey('by_status', $result);
        $this->assertArrayHasKey('by_topic', $result);
        $this->assertArrayHasKey('by_priority', $result);
        $this->assertArrayHasKey('by_month', $result);
        $this->assertSame('VPN', $result['filters_applied']['query']);
        $this->assertArrayHasKey('Open', $result['by_status']);
        $this->assertArrayHasKey('Support', $result['by_department']);
    }

    public function testAnalyzeStatsFallsBackToReadStats(): void
    {
        $this->setupApiKey(['can_read_stats' => true]);
        $this->setupCatalog();
        $this->createTestTicket();

        $result = $this->controller()->analyzeTicketStats([]);
        $this->assertSame(1, $result['total']);
    }

    public function testAnalyzeStatsFallsBackToReadTickets(): void
    {
        $this->setupApiKey(['can_read_tickets' => true]);
        $this->setupCatalog();
        $this->createTestTicket();

        $result = $this->controller()->analyzeTicketStats([]);
        $this->assertSame(1, $result['total']);
    }

    public function testAnalyzeStatsRejectsUnauthorized(): void
    {
        $this->setupApiKey(['can_create_tickets' => true]);
        $this->expectException(Exception::class);
        $this->expectExceptionCode(401);
        $this->controller()->analyzeTicketStats([]);
    }

    public function testAnalyzeStatsRejectsInvalidDate(): void
    {
        $this->setupApiKey(['can_analyze_stats' => true]);
        $this->expectException(Exception::class);
        $this->expectExceptionCode(400);
        $this->controller()->analyzeTicketStats(['createdFrom' => 'yesterday']);
    }

    public function testBulkSearchWrapsPaginationAndCapsAt500(): void
    {
        $this->setupApiKey(['can_bulk_search' => true]);
        $this->setupCatalog();
        for ($i = 0; $i < 12; $i++) {
            $this->createTestTicket(['subject' => "Pager {$i}"]);
        }

        $page = $this->controller()->searchTicketsBulk(['limit' => 5, 'offset' => 0]);
        $this->assertCount(5, $page['tickets']);
        $this->assertSame(5, $page['count']);
        $this->assertSame(5, $page['limit']);
        $this->assertSame(0, $page['offset']);
        $this->assertTrue($page['has_more']);
        $this->assertSame(5, $page['next_offset']);
        $this->assertArrayNotHasKey('thread', $page['tickets'][0]);

        $last = $this->controller()->searchTicketsBulk(['limit' => 5, 'offset' => 10]);
        $this->assertCount(2, $last['tickets']);
        $this->assertFalse($last['has_more']);
        $this->assertArrayNotHasKey('next_offset', $last);
    }

    public function testBulkSearchLimitCapsAt500(): void
    {
        $this->setupApiKey(['can_bulk_search' => true]);
        $this->setupCatalog();
        for ($i = 0; $i < 510; $i++) {
            $this->createTestTicket();
        }

        $page = $this->controller()->searchTicketsBulk(['limit' => 900]);
        $this->assertCount(500, $page['tickets']);
        $this->assertSame(500, $page['limit']);
        $this->assertTrue($page['has_more']);
        $this->assertSame(500, $page['next_offset']);
    }

    public function testBulkSearchFiltersByTopicStaffAndNumbers(): void
    {
        $this->setupApiKey(['can_search_tickets' => true]);
        $this->setupCatalog();
        $keep = $this->createTestTicket(['topic_id' => 2, 'staff_id' => 1, 'subject' => 'Keep me']);
        $this->createTestTicket(['topic_id' => 1, 'staff_id' => 1]);

        $page = $this->controller()->searchTicketsBulk([
            'topic' => 'Billing',
            'staffId' => 1,
            'numbers' => [$keep->getNumber()],
        ]);

        $this->assertSame(1, $page['count']);
        $this->assertSame($keep->getNumber(), $page['tickets'][0]['number']);
    }

    public function testBulkGetReturnsFullTicketPayload(): void
    {
        $this->setupApiKey(['can_bulk_read' => true]);
        $this->setupCatalog();
        $first = $this->createTestTicket(['subject' => 'Full detail A', 'duedate' => '2026-09-01 12:00:00']);
        $second = $this->createTestTicket(['subject' => 'Full detail B']);

        $result = $this->controller()->getTicketsBulk([
            'numbers' => [$first->getNumber(), $second->getNumber(), '999999'],
        ]);

        $this->assertSame(2, $result['count']);
        $this->assertSame(3, $result['requested']);
        $this->assertSame(['999999'], $result['missing']);
        $ticket = $result['tickets'][0];
        $this->assertSame($first->getId(), $ticket['id']);
        $this->assertSame($first->getNumber(), $ticket['number']);
        $this->assertArrayHasKey('thread', $ticket);
        $this->assertArrayHasKey('user', $ticket);
        $this->assertArrayHasKey('children', $ticket);
        $this->assertArrayHasKey('duedate', $ticket);
        $this->assertArrayHasKey('sla', $ticket);
        $this->assertArrayHasKey('staff', $ticket);
        $this->assertArrayHasKey('ip', $ticket);
        $this->assertSame('2026-09-01 12:00:00', $ticket['duedate']);
        $this->assertIsArray($ticket['user']);
        $this->assertArrayHasKey('name', $ticket['user']);
        $this->assertArrayHasKey('email', $ticket['user']);
    }

    public function testBulkGetFallsBackToReadTickets(): void
    {
        $this->setupApiKey(['can_read_tickets' => true]);
        $this->setupCatalog();
        $ticket = $this->createTestTicket();

        $result = $this->controller()->getTicketsBulk(['numbers' => [$ticket->getNumber()]]);
        $this->assertSame(1, $result['count']);
        $this->assertArrayHasKey('thread', $result['tickets'][0]);
    }

    public function testBulkGetRejectsMoreThan50(): void
    {
        $this->setupApiKey(['can_bulk_read' => true]);
        $numbers = array_map('strval', range(1, 51));
        $this->expectException(Exception::class);
        $this->expectExceptionCode(400);
        $this->controller()->getTicketsBulk(['numbers' => $numbers]);
    }

    public function testBulkGetRequiresNumbers(): void
    {
        $this->setupApiKey(['can_bulk_read' => true]);
        $this->expectException(Exception::class);
        $this->expectExceptionCode(400);
        $this->controller()->getTicketsBulk([]);
    }
}
