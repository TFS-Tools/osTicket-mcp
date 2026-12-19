<?php

use PHPUnit\Framework\TestCase;

require_once __DIR__ . '/../../lib/Services/KnowledgeBaseService.php';

/**
 * Unit tests for KnowledgeBaseService
 */
class KnowledgeBaseServiceTest extends TestCase
{
    private KnowledgeBaseService $service;

    protected function setUp(): void
    {
        FAQ::$mockData = [];
        FAQ::$nextId = 1;
        Category::$mockData = [];
        Topic::$mockData = [];
        KnowledgeBaseService::resetInstance();
        $this->service = KnowledgeBaseService::getInstance();

        $public = new Category(['id' => 2, 'name' => 'Outlook', 'ispublic' => 1]);
        $internal = new Category(['id' => 1, 'name' => 'Ticketsystem', 'ispublic' => 0]);
        Category::$mockData[2] = $public;
        Category::$mockData[1] = $internal;

        Topic::$mockData[28] = new Topic(['id' => 28, 'name' => 'Email', 'active' => true]);
    }

    public function testGetArticleReturnsFullPayload(): void
    {
        $faq = new FAQ([
            'faq_id' => 6,
            'question' => 'How do I add a mailbox in Outlook?',
            'answer' => '<p>Open Outlook and add the account.</p>',
            'notes' => 'Staff note',
            'category_id' => 2,
            'ispublished' => 1,
            'topics' => [28],
        ]);
        FAQ::$mockData[6] = $faq;
        FAQ::$nextId = 7;

        $result = $this->service->getArticle(6);

        $this->assertSame(6, $result['id']);
        $this->assertSame('How do I add a mailbox in Outlook?', $result['question']);
        $this->assertSame('<p>Open Outlook and add the account.</p>', $result['answer']);
        $this->assertSame(2, $result['categoryId']);
        $this->assertSame('Outlook', $result['category']);
        $this->assertSame('public', $result['listingType']);
        $this->assertSame(1, $result['listingTypeId']);
        $this->assertTrue($result['isPublished']);
        $this->assertSame([28], $result['helpTopicIds']);
        $this->assertSame(['Email'], $result['helpTopics']);
        $this->assertSame('Staff note', $result['notes']);
        $this->assertArrayHasKey('attachments', $result);
    }

    public function testGetArticleThrows404WhenMissing(): void
    {
        $this->expectException(Exception::class);
        $this->expectExceptionCode(404);
        $this->service->getArticle(999);
    }

    public function testListArticlesOmitsAnswerByDefault(): void
    {
        FAQ::$mockData[1] = new FAQ([
            'faq_id' => 1,
            'question' => 'Public Outlook article',
            'answer' => '<p>Long answer body that should be teasered.</p>',
            'category_id' => 2,
            'ispublished' => 1,
        ]);

        $result = $this->service->listArticles([]);

        $this->assertCount(1, $result);
        $this->assertArrayNotHasKey('answer', $result[0]);
        $this->assertArrayHasKey('teaser', $result[0]);
        $this->assertSame('Public Outlook article', $result[0]['question']);
    }

    public function testListArticlesFiltersByCategoryNameAndQuery(): void
    {
        FAQ::$mockData[1] = new FAQ([
            'faq_id' => 1,
            'question' => 'Wie kann ich die API nutzen?',
            'answer' => '<p>API docs</p>',
            'category_id' => 1,
            'ispublished' => 0,
        ]);
        FAQ::$mockData[2] = new FAQ([
            'faq_id' => 2,
            'question' => 'Outlook mailbox',
            'answer' => '<p>mailbox help</p>',
            'category_id' => 2,
            'ispublished' => 1,
        ]);

        $result = $this->service->listArticles([
            'category' => 'Outlook',
            'query' => 'mailbox',
        ]);

        $this->assertCount(1, $result);
        $this->assertSame(2, $result[0]['id']);
    }

    public function testCreateArticlePersistsAndReturnsArticle(): void
    {
        $result = $this->service->createArticle([
            'question' => 'How do I reset my iPhone?',
            'answer' => '<p>Hold the side button.</p>',
            'categoryId' => 2,
            'listingType' => 'public',
            'topics' => [28],
            'notes' => 'From API',
        ]);

        $this->assertSame('How do I reset my iPhone?', $result['question']);
        $this->assertSame('<p>Hold the side button.</p>', $result['answer']);
        $this->assertSame(2, $result['categoryId']);
        $this->assertSame('public', $result['listingType']);
        $this->assertNotEmpty($result['id']);
        $this->assertArrayHasKey($result['id'], FAQ::$mockData);
    }

    public function testCreateArticleRequiresQuestion(): void
    {
        $this->expectException(Exception::class);
        $this->expectExceptionCode(400);
        $this->service->createArticle([
            'answer' => '<p>Body</p>',
            'categoryId' => 2,
        ]);
    }

    public function testCreateArticleRejectsUnknownCategory(): void
    {
        $this->expectException(Exception::class);
        $this->expectExceptionCode(404);
        $this->service->createArticle([
            'question' => 'Missing category',
            'answer' => '<p>Body</p>',
            'categoryId' => 999,
        ]);
    }

    public function testUpdateArticleChangesFields(): void
    {
        $faq = new FAQ([
            'faq_id' => 10,
            'question' => 'Old question',
            'answer' => '<p>Old</p>',
            'category_id' => 2,
            'ispublished' => 1,
        ]);
        FAQ::$mockData[10] = $faq;
        FAQ::$nextId = 11;

        $result = $this->service->updateArticle(10, [
            'question' => 'Updated question',
            'listingType' => 'internal',
        ]);

        $this->assertSame('Updated question', $result['question']);
        $this->assertSame('<p>Old</p>', $result['answer']);
        $this->assertSame('internal', $result['listingType']);
        $this->assertFalse($result['isPublished']);
    }

    public function testListCategoriesReturnsVisibility(): void
    {
        $result = $this->service->listCategories();

        $this->assertCount(2, $result);
        $names = array_column($result, 'name');
        $this->assertContains('Outlook', $names);
        $this->assertContains('Ticketsystem', $names);
    }
}
