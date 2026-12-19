<?php

use PHPUnit\Framework\TestCase;

/**
 * RED Phase: Format Parameter Tests
 *
 * Tests für format-Parameter Validierung (markdown/html/text)
 */
class FormatParameterTest extends TestCase {

    public function testAcceptsMarkdownFormat(): void {
        $result = $this->validator()->validateFormat('markdown');

        $this->assertEquals('markdown', $result);
    }

    public function testAcceptsHtmlFormat(): void {
        $result = $this->validator()->validateFormat('html');

        $this->assertEquals('html', $result);
    }

    public function testAcceptsTextFormat(): void {
        $result = $this->validator()->validateFormat('text');

        $this->assertEquals('text', $result);
    }

    public function testRejectsInvalidFormat(): void {
        $this->expectException(Exception::class);
        $this->expectExceptionCode(400);

        $this->validator()->validateFormat('invalid');
    }

    public function testNormalizesFormatToLowercase(): void {
        $result = $this->validator()->validateFormat('MARKDOWN');

        $this->assertEquals('markdown', $result);
    }

    public function testTrimsWhitespaceFromFormat(): void {
        $result = $this->validator()->validateFormat('  html  ');

        $this->assertEquals('html', $result);
    }

    public function testRejectsEmptyFormat(): void {
        $this->expectException(Exception::class);
        $this->expectExceptionCode(400);

        $this->validator()->validateFormat('');
    }

    public function testRejectsNullFormat(): void {
        $this->expectException(Exception::class);
        $this->expectExceptionCode(400);

        $this->validator()->validateFormat(null);
    }

    private function validator(): TicketValidatorService {
        return TicketValidatorService::getInstance();
    }
}
