<?php

use PHPUnit\Framework\TestCase;

/**
 * RED Phase: ParentTicket Parameter Tests (Subtickets)
 */
class ParentTicketParameterTest extends TestCase {

    protected function setUp(): void {
        Ticket::$mockData = [];
    }

    public function testAcceptsValidParentTicketId(): void {
        // Parent ticket (not a child)
        Ticket::$mockData[100] = new Ticket([
            'id' => 100,
            'number' => 'TICKET-100',
            'dept_id' => 2,
            'is_child' => false
        ]);

        $result = TicketValidatorService::getInstance()->validateParentTicketId(100);

        $this->assertEquals(100, $result);
    }

    public function testRejectsNonExistentParentTicket(): void {
        $this->expectException(Exception::class);
        $this->expectExceptionCode(404);

        TicketValidatorService::getInstance()->validateParentTicketId(999);
    }

    public function testRejectsParentThatIsChild(): void {
        // Child ticket (already has parent)
        Ticket::$mockData[200] = new Ticket([
            'id' => 200,
            'number' => 'TICKET-200',
            'is_child' => true
        ]);

        $this->expectException(Exception::class);
        $this->expectExceptionCode(400);

        TicketValidatorService::getInstance()->validateParentTicketId(200);
    }
}
