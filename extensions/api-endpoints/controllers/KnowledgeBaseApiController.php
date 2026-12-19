<?php

declare(strict_types=1);

require_once __DIR__ . '/ExtendedTicketApiController.php';
require_once __DIR__ . '/../lib/Services/KnowledgeBaseService.php';
require_once __DIR__ . '/../lib/Services/PermissionChecker.php';
require_once __DIR__ . '/../lib/Enums/Permission.php';

/**
 * Knowledge Base API Controller
 *
 * Create, read, and update FAQ articles from osTicket's Knowledge Base (scp/kb.php).
 */
class KnowledgeBaseApiController extends ExtendedTicketApiController
{
    private KnowledgeBaseService $kbService;
    private PermissionChecker $kbPermissions;

    public function __construct()
    {
        parent::__construct();
        $this->kbService = KnowledgeBaseService::getInstance();
        $this->kbPermissions = PermissionChecker::getInstance();
    }

    /**
     * GET /api/kb-articles-get.php/{id}.json
     *
     * @return array<string, mixed>
     */
    public function getArticle(int $id): array
    {
        $this->requireKbPermission(Permission::ReadKb, 'knowledge base articles');

        return $this->kbService->getArticle($id);
    }

    /**
     * GET /api/kb-articles.php
     *
     * @param array<string, mixed> $params
     * @return array<int, array<string, mixed>>
     */
    public function listArticles(array $params): array
    {
        $this->requireKbPermission(Permission::ReadKb, 'knowledge base articles');

        return $this->kbService->listArticles($params);
    }

    /**
     * POST /api/kb-articles-create.php
     *
     * @param array<string, mixed> $data
     * @return array<string, mixed>
     */
    public function createArticle(array $data): array
    {
        $this->requireKbPermission(Permission::CreateKb);

        return $this->kbService->createArticle($data);
    }

    /**
     * PATCH/PUT /api/kb-articles-update.php/{id}.json
     *
     * @param array<string, mixed> $data
     * @return array<string, mixed>
     */
    public function updateArticle(int $id, array $data): array
    {
        $this->requireKbPermission(Permission::UpdateKb);

        return $this->kbService->updateArticle($id, $data);
    }

    /**
     * DELETE /api/kb-articles-delete.php/{id}.json
     *
     * @return array{deleted: bool, id: int, question: string}
     */
    public function deleteArticle(int $id): array
    {
        $this->requireKbPermission(Permission::DeleteKb);

        return $this->kbService->deleteArticle($id);
    }

    /**
     * GET /api/kb-categories.php
     *
     * Readable with any knowledge-base permission so create/update clients
     * can resolve category IDs without a separate read grant.
     *
     * @param array<string, mixed> $params
     * @return array<int, array<string, mixed>>
     */
    public function listCategories(array $params = []): array
    {
        $key = $this->requireApiKey();
        if (!$key) {
            throw new Exception('API key not authorized', 401);
        }

        if (!$this->kbPermissions->hasAny(
            $key,
            Permission::ReadKb,
            Permission::CreateKb,
            Permission::UpdateKb,
            Permission::DeleteKb
        )) {
            throw new Exception(Permission::ReadKb->unauthorizedMessage('knowledge base categories'), 401);
        }

        return $this->kbService->listCategories($params);
    }

    private function requireKbPermission(Permission $permission, string $context = ''): void
    {
        $key = $this->requireApiKey();
        if (!$key) {
            throw new Exception('API key not authorized', 401);
        }

        $this->kbPermissions->require($key, $permission, $context);
    }
}
