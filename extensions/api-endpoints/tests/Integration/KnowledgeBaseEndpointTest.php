<?php

use PHPUnit\Framework\TestCase;

/**
 * Integration tests for Knowledge Base API controller permissions and workflows
 */
class KnowledgeBaseEndpointTest extends TestCase
{
    protected function setUp(): void
    {
        FAQ::$mockData = [];
        FAQ::$nextId = 1;
        Category::$mockData = [];
        Topic::$mockData = [];
        API::$mockData = [];
        KnowledgeBaseService::resetInstance();

        Category::$mockData[2] = new Category(['id' => 2, 'name' => 'Outlook', 'ispublic' => 1]);
        Topic::$mockData[28] = new Topic(['id' => 28, 'name' => 'Email', 'active' => true]);
    }

    public function testGetArticleRequiresReadPermission(): void
    {
        API::$mockData['test-key'] = new API([
            'key' => 'test-api-key',
            'can_create_kb' => true,
        ]);

        $this->expectException(Exception::class);
        $this->expectExceptionCode(401);

        $controller = new KnowledgeBaseApiController();
        $controller->getArticle(1);
    }

    public function testGetArticleWithReadPermission(): void
    {
        FAQ::$mockData[1] = new FAQ([
            'faq_id' => 1,
            'question' => 'API article',
            'answer' => '<p>Body</p>',
            'category_id' => 2,
            'ispublished' => 1,
        ]);

        API::$mockData['test-key'] = new API([
            'key' => 'test-api-key',
            'can_read_kb' => true,
        ]);

        $controller = new KnowledgeBaseApiController();
        $result = $controller->getArticle(1);

        $this->assertSame('API article', $result['question']);
        $this->assertSame('<p>Body</p>', $result['answer']);
    }

    public function testCreateArticleRequiresCreatePermission(): void
    {
        API::$mockData['test-key'] = new API([
            'key' => 'test-api-key',
            'can_read_kb' => true,
        ]);

        $this->expectException(Exception::class);
        $this->expectExceptionCode(401);

        $controller = new KnowledgeBaseApiController();
        $controller->createArticle([
            'question' => 'New',
            'answer' => '<p>Body</p>',
            'categoryId' => 2,
        ]);
    }

    public function testCreateAndUpdateWorkflow(): void
    {
        API::$mockData['test-key'] = new API([
            'key' => 'test-api-key',
            'can_read_kb' => true,
            'can_create_kb' => true,
            'can_update_kb' => true,
        ]);

        $controller = new KnowledgeBaseApiController();
        $created = $controller->createArticle([
            'question' => 'How do I reset my password?',
            'answer' => '<p>Use the self-service portal.</p>',
            'category' => 'Outlook',
            'listingType' => 'featured',
        ]);

        $this->assertSame('featured', $created['listingType']);
        $this->assertNotEmpty($created['id']);

        $updated = $controller->updateArticle($created['id'], [
            'answer' => '<p>Updated instructions.</p>',
        ]);

        $this->assertSame('<p>Updated instructions.</p>', $updated['answer']);
        $this->assertSame('How do I reset my password?', $updated['question']);
        $this->assertSame('featured', $updated['listingType']);
    }

    public function testDeleteArticleRequiresDeletePermission(): void
    {
        FAQ::$mockData[1] = new FAQ([
            'faq_id' => 1,
            'question' => 'To delete',
            'answer' => '<p>Body</p>',
            'category_id' => 2,
            'ispublished' => 1,
        ]);

        API::$mockData['test-key'] = new API([
            'key' => 'test-api-key',
            'can_update_kb' => true,
        ]);

        $this->expectException(Exception::class);
        $this->expectExceptionCode(401);

        $controller = new KnowledgeBaseApiController();
        $controller->deleteArticle(1);
    }

    public function testDeleteArticleRemovesFaq(): void
    {
        FAQ::$mockData[1] = new FAQ([
            'faq_id' => 1,
            'question' => 'To delete',
            'answer' => '<p>Body</p>',
            'category_id' => 2,
            'ispublished' => 1,
        ]);

        API::$mockData['test-key'] = new API([
            'key' => 'test-api-key',
            'can_delete_kb' => true,
        ]);

        $controller = new KnowledgeBaseApiController();
        $result = $controller->deleteArticle(1);

        $this->assertTrue($result['deleted']);
        $this->assertSame(1, $result['id']);
        $this->assertSame('To delete', $result['question']);
        $this->assertArrayNotHasKey(1, FAQ::$mockData);
    }

    public function testListCategoriesAllowedWithCreatePermissionOnly(): void
    {
        API::$mockData['test-key'] = new API([
            'key' => 'test-api-key',
            'can_create_kb' => true,
        ]);

        $controller = new KnowledgeBaseApiController();
        $result = $controller->listCategories();

        $this->assertNotEmpty($result);
        $this->assertSame('Outlook', $result[0]['name']);
    }

    public function testListCategoriesDeniedWithoutKbPermission(): void
    {
        API::$mockData['test-key'] = new API([
            'key' => 'test-api-key',
            'can_read_tickets' => true,
        ]);

        $this->expectException(Exception::class);
        $this->expectExceptionCode(401);

        $controller = new KnowledgeBaseApiController();
        $controller->listCategories();
    }
}
