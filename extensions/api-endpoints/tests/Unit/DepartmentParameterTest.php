<?php

use PHPUnit\Framework\TestCase;

/**
 * RED Phase: Department Parameter Tests
 */
class DepartmentParameterTest extends TestCase {

    protected function setUp(): void {
        // Reset mock data
        Dept::$mockData = [];
    }

    public function testAcceptsValidDepartmentId(): void {
        // Setup mock department
        Dept::$mockData[5] = new Dept(['id' => 5, 'name' => 'Support', 'active' => true]);

        $result = TicketValidatorService::getInstance()->validateDepartmentId(5);

        $this->assertEquals(5, $result);
    }

    public function testRejectsInvalidDepartmentId(): void {
        $this->expectException(Exception::class);
        $this->expectExceptionCode(404);

        TicketValidatorService::getInstance()->validateDepartmentId(999);
    }

    public function testRejectsInactiveDepartment(): void {
        // Setup inactive department
        Dept::$mockData[10] = new Dept(['id' => 10, 'name' => 'Closed', 'active' => false]);

        $this->expectException(Exception::class);
        $this->expectExceptionCode(400);

        TicketValidatorService::getInstance()->validateDepartmentId(10);
    }
}
