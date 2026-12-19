<?php
/**
 * Knowledge Base Service
 *
 * CRUD for osTicket FAQ articles (scp/kb.php) using the core FAQ/Category models.
 *
 * Tables: ost_faq, ost_faq_category, ost_faq_topic, ost_attachment (type=F)
 */

declare(strict_types=1);

class KnowledgeBaseService
{
    private const LISTING_TYPES = [
        0 => 'internal',
        1 => 'public',
        2 => 'featured',
    ];

    private const CATEGORY_VISIBILITY = [
        0 => 'private',
        1 => 'public',
        2 => 'featured',
    ];

    /**
     * Get a single knowledge base article by FAQ id
     *
     * @return array<string, mixed>
     * @throws Exception 404 if not found
     */
    public function getArticle(int $id): array
    {
        $faq = $this->lookupFaq($id);

        return $this->serializeArticle($faq, includeAnswer: true, includeNotes: true);
    }

    /**
     * List/search knowledge base articles
     *
     * @param array<string, mixed> $params
     * @return array<int, array<string, mixed>>
     */
    public function listArticles(array $params): array
    {
        $this->ensureFaqClasses();

        $query = isset($params['query']) ? trim((string)$params['query']) : '';
        $categoryId = $this->resolveCategoryFilter($params);
        $listingTypeId = $this->resolveListingTypeFilter($params);
        $limit = $this->resolvePaginationLimit($params['limit'] ?? null);
        $offset = max(0, (int)($params['offset'] ?? 0));
        $sort = $this->resolveSortField($params['sort'] ?? null);
        $includeAnswer = $this->toBool($params['include_answer'] ?? $params['includeAnswer'] ?? false);

        $faqs = FAQ::objects();

        if ($query !== '') {
            if (class_exists('Q')) {
                $faqs = $faqs->filter(Q::any([
                    'question__contains' => $query,
                    'answer__contains' => $query,
                ]));
            } else {
                $faqs = $faqs->filter(['question__contains' => $query]);
            }
        }

        if ($categoryId !== null) {
            $faqs = $faqs->filter(['category_id' => $categoryId]);
        }

        if ($listingTypeId !== null) {
            $faqs = $faqs->filter(['ispublished' => $listingTypeId]);
        }

        $faqs = match ($sort) {
            'created' => $faqs->order_by('-created'),
            'updated' => $faqs->order_by('-updated'),
            default => $faqs->order_by('question'),
        };

        $faqs = $faqs->limit($limit)->offset($offset);

        return array_map(
            fn($faq) => $this->serializeArticle($faq, includeAnswer: $includeAnswer, includeNotes: false),
            iterator_to_array($faqs)
        );
    }

    /**
     * Create a knowledge base article
     *
     * @param array<string, mixed> $data
     * @return array<string, mixed>
     * @throws Exception 400 on validation failure
     */
    public function createArticle(array $data): array
    {
        $this->ensureFaqClasses();

        $data = $this->prepareRichContent($data);
        $vars = $this->normalizeArticleInput($data, isCreate: true);

        $faq = FAQ::create();
        $errors = [];
        if (!$faq->update($vars, $errors)) {
            throw new Exception($this->formatFaqErrors($errors, 'Unable to create knowledge base article'), 400);
        }

        if (class_exists('Signal')) {
            $type = ['type' => 'created'];
            Signal::send('object.created', $faq, $type);
        }

        return $this->serializeArticle($faq, includeAnswer: true, includeNotes: true);
    }

    /**
     * Update a knowledge base article
     *
     * @param array<string, mixed> $data
     * @return array<string, mixed>
     * @throws Exception 404 if not found, 400 on validation failure
     */
    public function updateArticle(int $id, array $data): array
    {
        $faq = $this->lookupFaq($id);
        $data = $this->prepareRichContent($data);
        $vars = $this->normalizeArticleInput($data, isCreate: false, existing: $faq);
        $vars['id'] = $faq->getId();

        $errors = [];
        if (!$faq->update($vars, $errors)) {
            throw new Exception($this->formatFaqErrors($errors, 'Unable to update knowledge base article'), 400);
        }

        if (class_exists('Signal')) {
            $type = ['type' => 'edited'];
            Signal::send('object.edited', $faq, $type);
        }

        return $this->serializeArticle($faq, includeAnswer: true, includeNotes: true);
    }

    /**
     * Delete a knowledge base article
     *
     * @return array{deleted: bool, id: int, question: string}
     * @throws Exception 404 if not found, 500 if deletion fails
     */
    public function deleteArticle(int $id): array
    {
        $faq = $this->lookupFaq($id);
        $question = (string)$faq->getQuestion();

        if (!$faq->delete()) {
            throw new Exception('Unable to delete knowledge base article', 500);
        }

        return [
            'deleted' => true,
            'id' => $id,
            'question' => $question,
        ];
    }

    /**
     * List knowledge base categories
     *
     * @param array<string, mixed> $params
     * @return array<int, array<string, mixed>>
     */
    public function listCategories(array $params = []): array
    {
        $this->ensureFaqClasses();

        $categories = Category::objects();
        if (method_exists($categories, 'order_by')) {
            $categories = $categories->order_by('name');
        }

        $result = [];
        foreach ($categories as $category) {
            $result[] = $this->serializeCategory($category);
        }

        return $result;
    }

    /**
     * @return array<string, mixed>
     */
    private function serializeArticle(object $faq, bool $includeAnswer, bool $includeNotes): array
    {
        $category = method_exists($faq, 'getCategory') ? $faq->getCategory() : null;
        $listingTypeId = (int)$faq->ispublished;

        $article = [
            'id' => (int)$faq->getId(),
            'question' => (string)$faq->getQuestion(),
            'categoryId' => (int)$faq->getCategoryId(),
            'category' => $category ? (string)$category->getName() : null,
            'categoryPath' => $category && method_exists($category, 'getFullName')
                ? (string)$category->getFullName()
                : ($category ? (string)$category->getName() : null),
            'listingTypeId' => $listingTypeId,
            'listingType' => self::LISTING_TYPES[$listingTypeId] ?? 'internal',
            'isPublished' => method_exists($faq, 'isPublished') ? (bool)$faq->isPublished() : $listingTypeId !== 0,
            'helpTopicIds' => method_exists($faq, 'getHelpTopicsIds') ? array_values($faq->getHelpTopicsIds()) : [],
            'helpTopics' => method_exists($faq, 'getHelpTopicNames') ? array_values($faq->getHelpTopicNames()) : [],
            'created' => $faq->getCreateDate(),
            'updated' => $faq->getUpdateDate(),
        ];

        if (method_exists($faq, 'getTeaser') && !$includeAnswer) {
            $article['teaser'] = $faq->getTeaser();
        }

        if ($includeAnswer) {
            $article['answer'] = (string)$faq->getAnswer();
            $article['attachments'] = $this->getArticleAttachments($faq);
            $article['attachmentCount'] = count($article['attachments']);
        }

        if ($includeNotes && method_exists($faq, 'getNotes')) {
            $article['notes'] = (string)$faq->getNotes();
        }

        return $article;
    }

    /**
     * @return array<string, mixed>
     */
    private function serializeCategory(object $category): array
    {
        $visibilityId = (int)$category->ispublic;
        $parentId = $category->category_pid ?? null;

        return [
            'id' => (int)$category->getId(),
            'parentId' => $parentId !== null && $parentId !== '' ? (int)$parentId : null,
            'name' => (string)$category->getName(),
            'fullName' => method_exists($category, 'getFullName')
                ? (string)$category->getFullName()
                : (string)$category->getName(),
            'description' => method_exists($category, 'getDescription')
                ? (string)$category->getDescription()
                : '',
            'visibilityId' => $visibilityId,
            'visibility' => self::CATEGORY_VISIBILITY[$visibilityId] ?? 'private',
            'isPublic' => method_exists($category, 'isPublic')
                ? (bool)$category->isPublic()
                : $visibilityId !== 0,
            'faqCount' => method_exists($category, 'getNumFAQs') ? (int)$category->getNumFAQs(true) : 0,
            'created' => method_exists($category, 'getCreateDate') ? $category->getCreateDate() : null,
            'updated' => method_exists($category, 'getUpdateDate') ? $category->getUpdateDate() : null,
        ];
    }

    /**
     * @return array<int, array<string, mixed>>
     */
    private function getArticleAttachments(object $faq): array
    {
        if (!method_exists($faq, 'getAttachments')) {
            return [];
        }

        $attachments = $faq->getAttachments();
        if (!$attachments) {
            return [];
        }

        $meta = [];
        foreach ($attachments as $attachment) {
            $file = method_exists($attachment, 'getFile') ? $attachment->getFile() : null;
            if (!$file) {
                continue;
            }

            $meta[] = [
                'id' => (int)$attachment->getId(),
                'file_id' => (int)$file->getId(),
                'filename' => $file->getName(),
                'size' => (int)$file->getSize(),
                'mime_type' => method_exists($file, 'getMimeType')
                    ? $file->getMimeType()
                    : (method_exists($file, 'getType') ? $file->getType() : 'application/octet-stream'),
                'inline' => (bool)($attachment->inline ?? false),
            ];
        }

        return $meta;
    }

    /**
     * Convert data-URI images in HTML to osTicket inline files (cid: keys).
     * FAQ::update() then links them via Draft::getAttachmentIds().
     *
     * @param array<string, mixed> $data
     * @return array<string, mixed>
     */
    private function prepareRichContent(array $data): array
    {
        foreach (['answer', 'notes'] as $field) {
            if (isset($data[$field]) && is_string($data[$field])) {
                $data[$field] = $this->embedDataUriImages($data[$field]);
            }
        }

        return $data;
    }

    private function embedDataUriImages(string $html): string
    {
        if ($html === '' || !is_callable(['AttachmentFile', 'create'])) {
            return $html;
        }

        $replaced = preg_replace_callback(
            '/<img\b([^>]*?)\bsrc\s*=\s*(["\'])(data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9\/+=]+)\2([^>]*)>/i',
            function (array $match): string {
                $dataUri = $match[3];
                if (!preg_match('#^data:(image/[a-zA-Z0-9.+-]+);base64,(.+)$#s', $dataUri, $parts)) {
                    return $match[0];
                }

                $mime = strtolower($parts[1]);
                $ext = match ($mime) {
                    'image/jpeg', 'image/jpg' => 'jpg',
                    'image/gif' => 'gif',
                    'image/webp' => 'webp',
                    default => 'png',
                };

                $file = [
                    'name' => 'kb-inline-' . bin2hex(random_bytes(4)) . '.' . $ext,
                    'type' => $mime,
                    'data' => $parts[2],
                    'encoding' => 'base64',
                ];

                $created = AttachmentFile::create($file);
                if (!$created || !method_exists($created, 'getKey')) {
                    return $match[0];
                }

                return '<img' . $match[1] . ' src="cid:' . $created->getKey() . '"' . $match[4] . '>';
            },
            $html
        );

        return is_string($replaced) ? $replaced : $html;
    }

    /**
     * @param array<string, mixed> $data
     * @return array<string, mixed>
     */
    private function normalizeArticleInput(array $data, bool $isCreate, ?object $existing = null): array
    {
        $question = $data['question'] ?? ($existing ? $existing->getQuestion() : null);
        $answer = $data['answer'] ?? ($existing ? $existing->getAnswer() : null);
        $notes = $data['notes'] ?? ($existing && method_exists($existing, 'getNotes') ? $existing->getNotes() : '');
        $topicsProvided = array_key_exists('topics', $data)
            || array_key_exists('helpTopicIds', $data)
            || array_key_exists('help_topic_ids', $data);
        $topics = $data['topics'] ?? $data['helpTopicIds'] ?? $data['help_topic_ids'] ?? null;

        if (!$topicsProvided && $existing && method_exists($existing, 'getHelpTopicsIds')) {
            $topics = $existing->getHelpTopicsIds();
        }

        $categoryId = $this->resolveCategoryIdFromInput($data, $existing);
        $listingTypeId = $this->resolveListingTypeFromInput($data, $existing, $isCreate);

        if ($isCreate) {
            if ($question === null || trim((string)$question) === '') {
                throw new Exception('Question is required', 400);
            }
            if ($answer === null || trim((string)$answer) === '') {
                throw new Exception('Answer is required', 400);
            }
            if ($categoryId === null) {
                throw new Exception('Category is required (categoryId or category)', 400);
            }
        }

        if ($categoryId !== null && !Category::lookup($categoryId)) {
            throw new Exception('Category not found', 404);
        }

        if (is_array($topics)) {
            $topics = array_values(array_unique(array_map('intval', $topics)));
        } elseif ($topics === null) {
            $topics = [];
        } else {
            throw new Exception('topics must be an array of help topic IDs', 400);
        }

        if ($topicsProvided) {
            foreach ($topics as $topicId) {
                if ($topicId < 1 || (class_exists('Topic') && !Topic::lookup($topicId))) {
                    throw new Exception("Help topic not found: {$topicId}", 404);
                }
            }
        }

        return [
            'question' => is_string($question) ? $question : (string)$question,
            'answer' => is_string($answer) ? $answer : (string)$answer,
            'category_id' => $categoryId,
            'ispublished' => $listingTypeId,
            'notes' => is_string($notes) ? $notes : (string)$notes,
            'topics' => $topics,
        ];
    }

    /**
     * @param array<string, mixed> $data
     */
    private function resolveCategoryIdFromInput(array $data, ?object $existing): ?int
    {
        $raw = $data['categoryId'] ?? $data['category_id'] ?? null;
        if ($raw !== null && $raw !== '') {
            if (is_numeric($raw)) {
                return (int)$raw;
            }
            return $this->resolveCategoryByName((string)$raw);
        }

        if (isset($data['category']) && $data['category'] !== '') {
            if (is_numeric($data['category'])) {
                return (int)$data['category'];
            }
            return $this->resolveCategoryByName((string)$data['category']);
        }

        if ($existing) {
            return (int)$existing->getCategoryId();
        }

        return null;
    }

    /**
     * @param array<string, mixed> $data
     */
    private function resolveListingTypeFromInput(array $data, ?object $existing, bool $isCreate): int
    {
        $raw = $data['listingType'] ?? $data['listing_type'] ?? $data['ispublished'] ?? null;
        if ($raw === null || $raw === '') {
            if ($existing) {
                return (int)$existing->ispublished;
            }
            return $isCreate ? 1 : 0;
        }

        $resolved = $this->parseListingType($raw);
        if ($resolved === null) {
            throw new Exception('Invalid listingType. Allowed: internal, public, featured (or 0, 1, 2)', 400);
        }

        return $resolved;
    }

    /**
     * @param array<string, mixed> $params
     */
    private function resolveCategoryFilter(array $params): ?int
    {
        $raw = $params['categoryId'] ?? $params['category_id'] ?? $params['category'] ?? null;
        if ($raw === null || $raw === '') {
            return null;
        }

        if (is_numeric($raw)) {
            return (int)$raw;
        }

        return $this->resolveCategoryByName((string)$raw);
    }

    /**
     * @param array<string, mixed> $params
     */
    private function resolveListingTypeFilter(array $params): ?int
    {
        $raw = $params['listingType'] ?? $params['listing_type'] ?? $params['ispublished'] ?? null;
        if ($raw === null || $raw === '') {
            return null;
        }

        $resolved = $this->parseListingType($raw);
        if ($resolved === null) {
            throw new Exception('Invalid listingType. Allowed: internal, public, featured (or 0, 1, 2)', 400);
        }

        return $resolved;
    }

    private function parseListingType(mixed $raw): ?int
    {
        if (is_int($raw) || (is_string($raw) && is_numeric($raw))) {
            $id = (int)$raw;
            return array_key_exists($id, self::LISTING_TYPES) ? $id : null;
        }

        $name = strtolower(trim((string)$raw));
        $map = [
            'internal' => 0,
            'private' => 0,
            'public' => 1,
            'featured' => 2,
        ];

        return $map[$name] ?? null;
    }

    private function resolveCategoryByName(string $name): int
    {
        $this->ensureFaqClasses();
        $needle = strtolower(trim($name));

        foreach (Category::objects() as $category) {
            if (strtolower((string)$category->getName()) === $needle) {
                return (int)$category->getId();
            }
        }

        throw new Exception('Category not found', 404);
    }

    private function lookupFaq(int $id): object
    {
        $this->ensureFaqClasses();

        if ($id < 1) {
            throw new Exception('Invalid article ID', 400);
        }

        $faq = FAQ::lookup($id);
        if (!$faq) {
            throw new Exception('Knowledge base article not found', 404);
        }

        return $faq;
    }

    /**
     * @param array<string, mixed> $errors
     */
    private function formatFaqErrors(array $errors, string $fallback): string
    {
        if (isset($errors['err']) && $errors['err'] !== '') {
            return (string)$errors['err'];
        }

        $parts = [];
        foreach ($errors as $field => $message) {
            if ($message === '' || $message === null) {
                continue;
            }
            $parts[] = $field . ': ' . $message;
        }

        return $parts !== [] ? implode('; ', $parts) : $fallback;
    }

    private function resolvePaginationLimit(mixed $limit): int
    {
        if ($limit === null || $limit === '') {
            return 20;
        }

        $value = (int)$limit;
        if ($value < 1) {
            return 20;
        }

        return min($value, 500);
    }

    private function resolveSortField(?string $sort): string
    {
        $allowed = ['question', 'created', 'updated'];
        $value = strtolower(trim($sort ?? 'question'));

        return in_array($value, $allowed, true) ? $value : 'question';
    }

    private function toBool(mixed $value): bool
    {
        if (is_bool($value)) {
            return $value;
        }

        $normalized = strtolower(trim((string)$value));

        return in_array($normalized, ['1', 'true', 'yes', 'on'], true);
    }

    private function ensureFaqClasses(): void
    {
        if (!class_exists('FAQ') && defined('INCLUDE_DIR')) {
            require_once INCLUDE_DIR . 'class.faq.php';
        }

        if (!class_exists('FAQ')) {
            throw new Exception('Knowledge base classes are not available', 500);
        }
    }

    private static ?self $instance = null;

    public static function getInstance(): self
    {
        if (self::$instance === null) {
            self::$instance = new self();
        }

        return self::$instance;
    }

    public static function resetInstance(): void
    {
        self::$instance = null;
    }
}
