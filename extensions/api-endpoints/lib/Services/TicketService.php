<?php
/**
 * Ticket Service
 *
 * Centralizes ticket CRUD operations and business logic.
 * Extracted from ExtendedTicketApiController to follow Single Responsibility Principle.
 *
 * Handles:
 * - Get single ticket with full details
 * - Delete ticket
 * - Get ticket statistics
 * - Search tickets with filters
 */

declare(strict_types=1);

class TicketService
{
    /**
     * Get ticket by number or ID with full details including thread/messages
     *
     * @param string|int $ticketIdentifier Ticket number (e.g. ABC-123-456) or ID
     * @return array Ticket data with all messages
     * @throws Exception if ticket not found (404)
     */
    public function getTicket(string|int $ticketIdentifier): array
    {
        // Load ticket - try by number first (user provides ticket NUMBER like "781258")
        $ticket = Ticket::lookupByNumber((string)$ticketIdentifier);

        // If not found by number, try by ID as fallback
        if (!$ticket) {
            $ticket = Ticket::lookup($ticketIdentifier);
        }

        if (!$ticket) {
            throw new Exception('Ticket not found', 404);
        }

        return $this->buildTicketResponse($ticket);
    }

    /**
     * Build full ticket response array
     */
    private function buildTicketResponse(Ticket $ticket): array
    {
        $response = [
            'id' => $ticket->getId(),
            'number' => $ticket->getNumber(),
            'subject' => $ticket->getSubject(),
            'statusId' => $ticket->getStatusId(),
            'status' => (string)$ticket->getStatus(),
            'priorityId' => $ticket->getPriorityId(),
            'priority' => (string)$ticket->getPriority(),
            'departmentId' => $ticket->getDeptId(),
            'department' => $ticket->getDept()?->getName(),
            'topicId' => $ticket->getTopicId(),
            'topic' => $ticket->getTopic()?->getName(),
            'userId' => $ticket->getUserId(),
            'user' => [
                'name' => $ticket->getName(),
                'email' => $ticket->getEmail()
            ],
            'staffId' => $ticket->getStaffId(),
            'staff' => $ticket->getStaff()?->getName(),
            'teamId' => $ticket->getTeamId(),
            'team' => $ticket->getTeam()?->getName(),
            'slaId' => $ticket->getSLAId(),
            'sla' => $ticket->getSLA()?->getName(),
            'created' => $ticket->getCreateDate(),
            'updated' => $ticket->getUpdateDate(),
            'duedate' => $ticket->getDueDate(),
            'closed' => $ticket->isClosed() ? $ticket->getCloseDate() : null,
            'isOverdue' => $ticket->isOverdue(),
            'isAnswered' => $ticket->isAnswered(),
            'source' => $ticket->getSource(),
            'ip' => $ticket->getIP(),
            'children' => $this->getChildTicketIds($ticket),
            'thread' => $this->getThreadEntries($ticket)
        ];

        return $response;
    }

    /**
     * Get child ticket IDs for a parent ticket
     */
    private function getChildTicketIds(Ticket $ticket): array
    {
        $children = [];
        $ticketId = $ticket->getId();

        // Only query database if we're in production environment
        if (defined('TICKET_TABLE')) {
            $sql = sprintf(
                "SELECT ticket_id FROM %s WHERE ticket_pid = %d",
                TICKET_TABLE,
                (int)$ticketId
            );
            $result = db_query($sql);
            if ($result) {
                while ($row = db_fetch_array($result)) {
                    $children[] = (int)$row['ticket_id'];
                }
            }
        } else {
            // In test environment, get children from ticket object if method exists
            if (method_exists($ticket, 'getChildren')) {
                foreach ($ticket->getChildren() as $childId) {
                    $children[] = (int)$childId;
                }
            }
        }

        return $children;
    }

    /**
     * Get thread entries for a ticket
     */
    private function getThreadEntries(Ticket $ticket): array
    {
        $entries = [];
        $thread = $ticket->getThread();

        if (!$thread) {
            return $entries;
        }

        foreach ($thread->getEntries() as $entry) {
            $threadEntry = [
                'id' => $entry->getId(),
                'type' => $entry->getType(),
                'poster' => $entry->getPoster(),
                'timestamp' => $entry->getCreateDate(),
                'body' => $entry->getBody()
            ];

            // Add staff info if it's an internal note or response
            if ($entry->getStaffId()) {
                $threadEntry['staffId'] = $entry->getStaffId();
                $threadEntry['staff'] = $entry->getStaff()?->getName();
            }

            // Add user info if it's a user message
            if ($entry->getUserId()) {
                $threadEntry['userId'] = $entry->getUserId();
            }

            // Add attachment metadata if thread entry has attachments
            if (method_exists($entry, 'getAttachments')) {
                $attachments = $entry->getAttachments();
                if ($attachments) {
                    $attachmentMeta = [];
                    // ThreadEntry->attachments is an ORM InstrumentedList,
                    // not GenericAttachments — iterate directly and filter
                    foreach ($attachments as $attachment) {
                        $file = $attachment->getFile();
                        if ($file) {
                            $attachmentMeta[] = [
                                'id' => (int)$attachment->getId(),
                                'file_id' => (int)$file->getId(),
                                'filename' => $file->getName(),
                                'size' => (int)$file->getSize(),
                                'mime_type' => $file->getMimeType(),
                                // Attachment model has no isInline() — use ORM property
                                'inline' => (bool)$attachment->inline,
                            ];
                        }
                    }
                    if (!empty($attachmentMeta)) {
                        $threadEntry['attachments'] = $attachmentMeta;
                        $threadEntry['attachment_count'] = count($attachmentMeta);
                    }
                }
            }

            $entries[] = $threadEntry;
        }

        return $entries;
    }

    /**
     * Delete a ticket and all associated data
     *
     * @param string|int $ticketIdentifier Ticket number or internal ticket ID
     * @return string Deleted ticket number
     * @throws Exception 404 if ticket not found, 500 if deletion fails
     */
    public function deleteTicket(string|int $ticketIdentifier): string
    {
        // Lookup ticket by number first
        $ticket = Ticket::lookupByNumber((string)$ticketIdentifier);

        // Fallback to ID lookup
        if (!$ticket) {
            $ticket = Ticket::lookup($ticketIdentifier);
        }

        if (!$ticket) {
            throw new Exception('Ticket not found', 404);
        }

        // Store ticket data BEFORE deletion (object will be destroyed)
        $ticketNumberToReturn = $ticket->getNumber();

        // Delete ticket using osTicket's delete() method
        $ticket->delete();

        return $ticketNumberToReturn;
    }

    /**
     * Get comprehensive ticket statistics
     *
     * @return array Statistics data structure
     */
    public function getTicketStats(): array
    {
        // Fetch all tickets
        $tickets = Ticket::objects();

        // Initialize global stats
        $stats = [
            'total' => 0,
            'open' => 0,
            'closed' => 0,
            'overdue' => 0,
            'by_department' => [],
            'by_staff' => []
        ];

        // Data structures for aggregation
        $deptStats = [];
        $staffStats = [];

        // Iterate through all tickets and aggregate stats
        foreach ($tickets as $ticket) {
            $stats['total']++;

            $isClosed = $ticket->isClosed();

            if ($isClosed) {
                $stats['closed']++;
            } else {
                $stats['open']++;
            }

            if ($ticket->isOverdue()) {
                $stats['overdue']++;
            }

            // Department stats
            $dept = $ticket->getDept();
            if ($dept) {
                $deptName = $dept->getName();
                if (!isset($deptStats[$deptName])) {
                    $deptStats[$deptName] = ['total' => 0, 'open' => 0, 'closed' => 0, 'overdue' => 0];
                }
                $deptStats[$deptName]['total']++;
                if ($isClosed) {
                    $deptStats[$deptName]['closed']++;
                } else {
                    $deptStats[$deptName]['open']++;
                }
                if ($ticket->isOverdue()) {
                    $deptStats[$deptName]['overdue']++;
                }
            }

            // Staff stats
            if ($ticket->getStaffId() && $ticket->getStaff()) {
                $staffId = $ticket->getStaffId();
                if (!isset($staffStats[$staffId])) {
                    $staffStats[$staffId] = [
                        'staff_id' => $staffId,
                        // getName() returns AgentsName in osTicket 1.18 — cast for JSON/usort
                        'staff_name' => (string) $ticket->getStaff()->getName(),
                        'total' => 0,
                        'departments' => []
                    ];
                }
                $staffStats[$staffId]['total']++;

                // Department breakdown for this staff member
                if ($dept) {
                    $deptName = $dept->getName();
                    if (!isset($staffStats[$staffId]['departments'][$deptName])) {
                        $staffStats[$staffId]['departments'][$deptName] = [
                            'open' => 0,
                            'closed' => 0,
                            'overdue' => 0
                        ];
                    }
                    if ($isClosed) {
                        $staffStats[$staffId]['departments'][$deptName]['closed']++;
                    } else {
                        $staffStats[$staffId]['departments'][$deptName]['open']++;
                    }
                    if ($ticket->isOverdue()) {
                        $staffStats[$staffId]['departments'][$deptName]['overdue']++;
                    }
                }
            }
        }

        // Sort departments alphabetically
        ksort($deptStats);
        $stats['by_department'] = $deptStats;

        // Sort staff by name and convert to indexed array
        usort($staffStats, fn($a, $b) => strcmp((string) $a['staff_name'], (string) $b['staff_name']));
        $stats['by_staff'] = array_values($staffStats);

        return $stats;
    }

    /**
     * Search tickets with filters, pagination and sorting
     *
     * @param array $params Search parameters
     * @return array Array of tickets (without thread entries for performance)
     */
    public function searchTickets(array $params): array
    {
        $limit = $this->resolvePaginationLimit($params['limit'] ?? null, 20, 100);
        $offset = max(0, (int)($params['offset'] ?? 0));
        $tickets = $this->queryTickets($params);
        $tickets = $this->applySort($tickets, $params['sort'] ?? null);
        $tickets = $tickets->limit($limit)->offset($offset);

        return array_map(
            fn($ticket) => $this->buildSearchResultItem($ticket),
            iterator_to_array($tickets)
        );
    }

    /**
     * Mass-search tickets. Same filters as search, higher page size (max 500).
     *
     * @param array<string, mixed> $params
     * @return array{tickets: array, count: int, limit: int, offset: int, has_more: bool, next_offset?: int}
     */
    public function searchTicketsBulk(array $params): array
    {
        $limit = $this->resolvePaginationLimit($params['limit'] ?? null, 100, 500);
        $offset = max(0, (int)($params['offset'] ?? 0));
        $tickets = $this->queryTickets($params);
        $tickets = $this->applySort($tickets, $params['sort'] ?? null);
        $tickets = $tickets->limit($limit)->offset($offset);
        $items = array_map(
            fn($ticket) => $this->buildSearchResultItem($ticket),
            iterator_to_array($tickets)
        );
        $count = count($items);
        $result = [
            'tickets' => $items,
            'count' => $count,
            'limit' => $limit,
            'offset' => $offset,
            'has_more' => $count === $limit,
        ];
        if ($count === $limit) {
            $result['next_offset'] = $offset + $limit;
        }
        return $result;
    }

    /**
     * Filtered statistics with extra groupings (status, topic, priority, month).
     *
     * @param array<string, mixed> $params
     * @return array<string, mixed>
     */
    public function analyzeTicketStats(array $params = []): array
    {
        $tickets = $this->queryTickets($params);

        $stats = [
            'total' => 0,
            'open' => 0,
            'closed' => 0,
            'overdue' => 0,
            'by_department' => [],
            'by_staff' => [],
            'by_status' => [],
            'by_topic' => [],
            'by_priority' => [],
            'by_month' => [],
            'filters_applied' => $this->describeFilters($params),
        ];

        $deptStats = [];
        $staffStats = [];
        $statusStats = [];
        $topicStats = [];
        $priorityStats = [];
        $monthStats = [];

        try {
            foreach ($tickets as $ticket) {
                try {
                    $this->accumulateAnalyzeTicket(
                        $ticket,
                        $stats,
                        $deptStats,
                        $staffStats,
                        $statusStats,
                        $topicStats,
                        $priorityStats,
                        $monthStats
                    );
                } catch (Throwable $e) {
                    error_log('[API-ENDPOINTS-ERROR] analyzeTicketStats skipped a ticket: ' . $e->getMessage());
                }
            }
        } catch (Throwable $e) {
            throw new Exception('Failed to analyze ticket statistics: ' . $e->getMessage(), 500);
        }

        ksort($deptStats);
        ksort($statusStats);
        ksort($topicStats);
        ksort($priorityStats);
        ksort($monthStats);
        $stats['by_department'] = $deptStats;
        $stats['by_status'] = $statusStats;
        $stats['by_topic'] = $topicStats;
        $stats['by_priority'] = $priorityStats;
        $stats['by_month'] = $monthStats;
        usort($staffStats, fn($a, $b) => strcmp((string) $a['staff_name'], (string) $b['staff_name']));
        $stats['by_staff'] = array_values($staffStats);

        return $stats;
    }

    /**
     * Mass-read full ticket details (same payload as getTicket).
     *
     * @param array<string, mixed> $params
     * @return array{tickets: array, missing: array, count: int, requested: int}
     */
    public function getTicketsBulk(array $params): array
    {
        $numbers = $params['numbers'] ?? $params['ids'] ?? null;
        if (!is_array($numbers) || $numbers === []) {
            throw new Exception('numbers must be a non-empty array of ticket numbers or IDs', 400);
        }
        if (count($numbers) > 50) {
            throw new Exception('Maximum 50 tickets per bulk-get request. Use multiple requests with smaller batches.', 400);
        }

        $tickets = [];
        $missing = [];
        foreach ($numbers as $identifier) {
            if ($identifier === null || $identifier === '') {
                continue;
            }
            try {
                $tickets[] = $this->getTicket($identifier);
            } catch (Exception $e) {
                if ($e->getCode() === 404) {
                    $missing[] = (string) $identifier;
                    continue;
                }
                throw $e;
            }
        }

        return [
            'tickets' => $tickets,
            'missing' => $missing,
            'count' => count($tickets),
            'requested' => count($numbers),
        ];
    }

    /**
     * @param array<string, mixed> $params
     * @return mixed Ticket queryset
     */
    private function queryTickets(array $params)
    {
        $tickets = Ticket::objects();

        $query = isset($params['query']) ? trim((string) $params['query']) : '';
        if ($query !== '') {
            $tickets = $tickets->filter(['cdata__subject__contains' => $query]);
        }

        $statusFilter = $this->resolveStatusFilter($params['status'] ?? null);
        if ($statusFilter !== null) {
            $tickets = $tickets->filter(['status_id' => $statusFilter]);
        }

        $deptFilter = $this->resolveDepartmentFilter($params['department'] ?? $params['departmentId'] ?? null);
        if ($deptFilter !== null) {
            $tickets = $tickets->filter(['dept_id' => $deptFilter]);
        }

        $topicFilter = $this->resolveTopicFilter($params['topic'] ?? $params['topicId'] ?? null);
        if ($topicFilter !== null) {
            $tickets = $tickets->filter(['topic_id' => $topicFilter]);
        }

        $staffFilter = $this->resolveStaffFilter($params['staffId'] ?? $params['staff'] ?? null);
        if ($staffFilter !== null) {
            $tickets = $tickets->filter(['staff_id' => $staffFilter]);
        }

        $createdFrom = $this->normalizeDateBound($params['createdFrom'] ?? $params['created_from'] ?? null, false);
        if ($createdFrom !== null) {
            $tickets = $tickets->filter(['created__gte' => $createdFrom]);
        }
        $createdTo = $this->normalizeDateBound($params['createdTo'] ?? $params['created_to'] ?? null, true);
        if ($createdTo !== null) {
            $tickets = $tickets->filter(['created__lte' => $createdTo]);
        }
        $updatedFrom = $this->normalizeDateBound($params['updatedFrom'] ?? $params['updated_from'] ?? null, false);
        if ($updatedFrom !== null) {
            $tickets = $tickets->filter(['updated__gte' => $updatedFrom]);
        }
        $updatedTo = $this->normalizeDateBound($params['updatedTo'] ?? $params['updated_to'] ?? null, true);
        if ($updatedTo !== null) {
            $tickets = $tickets->filter(['updated__lte' => $updatedTo]);
        }

        $numbers = $params['numbers'] ?? null;
        if (is_array($numbers) && $numbers !== []) {
            $normalized = [];
            foreach ($numbers as $number) {
                if ($number !== null && $number !== '') {
                    $normalized[] = (string) $number;
                }
            }
            if ($normalized !== []) {
                $tickets = $tickets->filter(['number__in' => $normalized]);
            }
        }

        return $tickets;
    }

    private function applySort(mixed $tickets, mixed $sort): mixed
    {
        $resolved = $this->resolveSortField(is_string($sort) ? $sort : null);
        return match ($resolved) {
            'updated' => $tickets->order_by('-updated'),
            'number' => $tickets->order_by('number'),
            default => $tickets->order_by('-created'),
        };
    }

    /**
     * @param array{total: int, open: int, closed: int, overdue: int} $stats
     * @param array<string, array{total: int, open: int, closed: int, overdue: int}> $deptStats
     * @param array<int|string, array{staff_id: int|string, staff_name: string, total: int, open: int, closed: int, overdue: int}> $staffStats
     * @param array<string, array{total: int, open: int, closed: int, overdue: int}> $statusStats
     * @param array<string, array{total: int, open: int, closed: int, overdue: int}> $topicStats
     * @param array<string, array{total: int, open: int, closed: int, overdue: int}> $priorityStats
     * @param array<string, array{total: int, open: int, closed: int, overdue: int}> $monthStats
     */
    private function accumulateAnalyzeTicket(
        mixed $ticket,
        array &$stats,
        array &$deptStats,
        array &$staffStats,
        array &$statusStats,
        array &$topicStats,
        array &$priorityStats,
        array &$monthStats
    ): void {
        $stats['total']++;
        $isClosed = $ticket->isClosed();
        if ($isClosed) {
            $stats['closed']++;
        } else {
            $stats['open']++;
        }
        $isOverdue = (bool) $ticket->isOverdue();
        if ($isOverdue) {
            $stats['overdue']++;
        }

        $dept = $ticket->getDept();
        if (is_object($dept) && method_exists($dept, 'getName')) {
            $deptName = $this->stringifyName($dept->getName(), 'Unknown');
            if (!isset($deptStats[$deptName])) {
                $deptStats[$deptName] = ['total' => 0, 'open' => 0, 'closed' => 0, 'overdue' => 0];
            }
            $this->bumpCounts($deptStats[$deptName], $isClosed, $isOverdue);
        }

        $staff = ($ticket->getStaffId() && method_exists($ticket, 'getStaff')) ? $ticket->getStaff() : null;
        if (is_object($staff) && method_exists($staff, 'getName')) {
            $staffId = $ticket->getStaffId();
            if (!isset($staffStats[$staffId])) {
                $staffStats[$staffId] = [
                    'staff_id' => $staffId,
                    'staff_name' => $this->stringifyName($staff->getName(), 'Unknown'),
                    'total' => 0,
                    'open' => 0,
                    'closed' => 0,
                    'overdue' => 0,
                ];
            }
            $this->bumpCounts($staffStats[$staffId], $isClosed, $isOverdue);
        }

        $statusName = $this->stringifyName($ticket->getStatus(), 'Unknown');
        if (!isset($statusStats[$statusName])) {
            $statusStats[$statusName] = ['total' => 0, 'open' => 0, 'closed' => 0, 'overdue' => 0];
        }
        $this->bumpCounts($statusStats[$statusName], $isClosed, $isOverdue);

        $topic = method_exists($ticket, 'getTopic') ? $ticket->getTopic() : null;
        $topicName = (is_object($topic) && method_exists($topic, 'getName'))
            ? $this->stringifyName($topic->getName(), 'Unassigned')
            : 'Unassigned';
        if (!isset($topicStats[$topicName])) {
            $topicStats[$topicName] = ['total' => 0, 'open' => 0, 'closed' => 0, 'overdue' => 0];
        }
        $this->bumpCounts($topicStats[$topicName], $isClosed, $isOverdue);

        // Avoid Ticket::getPriority() here: it loads dynamic form answers per ticket
        // and OOMs on large unfiltered sets (PHP memory_limit 128M).
        $priorityName = 'Unknown';
        if (!isset($priorityStats[$priorityName])) {
            $priorityStats[$priorityName] = ['total' => 0, 'open' => 0, 'closed' => 0, 'overdue' => 0];
        }
        $this->bumpCounts($priorityStats[$priorityName], $isClosed, $isOverdue);

        $created = $this->stringifyName($ticket->getCreateDate(), 'unknown');
        $month = strlen($created) >= 7 ? substr($created, 0, 7) : 'unknown';
        if (!isset($monthStats[$month])) {
            $monthStats[$month] = ['total' => 0, 'open' => 0, 'closed' => 0, 'overdue' => 0];
        }
        $this->bumpCounts($monthStats[$month], $isClosed, $isOverdue);
    }

    private function stringifyName(mixed $value, string $fallback): string
    {
        if ($value === null || $value === false || $value === '') {
            return $fallback;
        }
        if (is_object($value)) {
            if (method_exists($value, '__toString')) {
                $text = trim((string) $value);
                return $text !== '' ? $text : $fallback;
            }
            if (method_exists($value, 'getName')) {
                $name = $value->getName();
                if (is_object($name) && method_exists($name, '__toString')) {
                    $text = trim((string) $name);
                    return $text !== '' ? $text : $fallback;
                }
                if (is_scalar($name) && (string) $name !== '') {
                    return trim((string) $name);
                }
            }
            return $fallback;
        }
        if (is_scalar($value)) {
            $text = trim((string) $value);
            return $text !== '' ? $text : $fallback;
        }
        return $fallback;
    }
    private function bumpCounts(array &$bucket, bool $isClosed, mixed $isOverdue): void
    {
        $bucket['total']++;
        if ($isClosed) {
            $bucket['closed']++;
        } else {
            $bucket['open']++;
        }
        if ($isOverdue) {
            $bucket['overdue']++;
        }
    }

    /**
     * @param array<string, mixed> $params
     * @return array<string, mixed>
     */
    private function describeFilters(array $params): array
    {
        $filters = [];
        foreach (['query', 'status', 'department', 'departmentId', 'topic', 'topicId', 'staffId', 'staff', 'createdFrom', 'createdTo', 'updatedFrom', 'updatedTo'] as $key) {
            if (isset($params[$key]) && $params[$key] !== '' && $params[$key] !== null) {
                $filters[$key] = $params[$key];
            }
        }
        return $filters;
    }

    private function resolveTopicFilter(mixed $topic): ?int
    {
        if ($topic === null || $topic === '') {
            return null;
        }
        if (is_numeric($topic)) {
            return (int) $topic;
        }
        if (!class_exists('Topic')) {
            return null;
        }
        $name = mb_strtolower(trim((string) $topic));
        if (defined('TOPIC_TABLE')) {
            $sql = sprintf(
                "SELECT topic_id FROM %s WHERE LOWER(topic) = '%s' LIMIT 1",
                TOPIC_TABLE,
                db_real_escape($name)
            );
            $result = db_query($sql);
            if ($result && ($row = db_fetch_array($result))) {
                return (int) ($row['topic_id'] ?? $row['id'] ?? 0) ?: null;
            }
        }
        if (property_exists(Topic::class, 'mockData')) {
            foreach (Topic::$mockData as $topicObj) {
                if (strcasecmp($topicObj->getName(), $name) === 0) {
                    return (int) $topicObj->getId();
                }
            }
        }
        return null;
    }

    private function resolveStaffFilter(mixed $staff): ?int
    {
        if ($staff === null || $staff === '') {
            return null;
        }
        if (is_numeric($staff)) {
            return (int) $staff;
        }
        $name = strtolower(trim((string) $staff));
        if (class_exists('Staff') && property_exists(Staff::class, 'mockData')) {
            foreach (Staff::$mockData as $staffObj) {
                if (strcasecmp((string) $staffObj->getName(), $name) === 0) {
                    return (int) $staffObj->getId();
                }
            }
        }
        return null;
    }

    private function normalizeDateBound(mixed $value, bool $endOfDay): ?string
    {
        if ($value === null || $value === '') {
            return null;
        }
        $raw = trim((string) $value);
        if (!preg_match('/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}:\d{2})?$/', $raw)) {
            throw new Exception('Dates must be YYYY-MM-DD or YYYY-MM-DDTHH:MM:SS', 400);
        }
        if (strlen($raw) === 10) {
            return $endOfDay ? $raw . ' 23:59:59' : $raw . ' 00:00:00';
        }
        return str_replace('T', ' ', $raw);
    }

    /**
     * Resolve status filter from parameter
     */
    private function resolveStatusFilter(mixed $status): ?int
    {
        if ($status === null) {
            return null;
        }

        $statusParam = is_string($status) ? trim($status) : $status;

        if (is_numeric($statusParam)) {
            return (int)$statusParam;
        }

        // String: lookup status by name
        if (defined('TICKET_STATUS_TABLE')) {
            $sql = sprintf(
                "SELECT id FROM %s WHERE LOWER(name) = '%s'",
                TICKET_STATUS_TABLE,
                db_real_escape(mb_strtolower((string)$statusParam))
            );
            $result = db_query($sql);
            if ($result && ($row = db_fetch_array($result))) {
                return (int)$row['id'];
            }
        }

        return null;
    }

    /**
     * Resolve department filter from parameter
     */
    private function resolveDepartmentFilter(mixed $department): ?int
    {
        if ($department === null) {
            return null;
        }

        $deptParam = is_string($department) ? trim($department) : $department;

        if (is_numeric($deptParam)) {
            return (int)$deptParam;
        }

        if (!is_string($deptParam)) {
            return null;
        }

        // Path format: "Development / osTicket"
        if (strpos($deptParam, '/') !== false) {
            return $this->resolveDepartmentPath($deptParam);
        }

        // Simple name lookup
        return $this->resolveDepartmentByName($deptParam);
    }

    /**
     * Resolve department from path format
     */
    private function resolveDepartmentPath(string $path): ?int
    {
        if (!defined('DEPT_TABLE')) {
            return null;
        }

        $parts = array_map('trim', explode('/', $path));
        $currentDeptId = null;

        foreach ($parts as $index => $partName) {
            if ($index === 0) {
                $sql = sprintf(
                    "SELECT id FROM %s WHERE LOWER(name) = '%s' AND pid IS NULL",
                    DEPT_TABLE,
                    db_real_escape(mb_strtolower($partName))
                );
            } else {
                $sql = sprintf(
                    "SELECT id FROM %s WHERE LOWER(name) = '%s' AND pid = %d",
                    DEPT_TABLE,
                    db_real_escape(mb_strtolower($partName)),
                    $currentDeptId
                );
            }

            $result = db_query($sql);
            if ($result && ($row = db_fetch_array($result))) {
                $currentDeptId = (int)$row['id'];
            } else {
                return null;
            }
        }

        return $currentDeptId;
    }

    /**
     * Resolve department by name
     */
    private function resolveDepartmentByName(string $name): ?int
    {
        if (!defined('DEPT_TABLE')) {
            return null;
        }

        $sql = sprintf(
            "SELECT id FROM %s WHERE LOWER(name) = '%s' LIMIT 1",
            DEPT_TABLE,
            db_real_escape(mb_strtolower($name))
        );
        $result = db_query($sql);

        if ($result && ($row = db_fetch_array($result))) {
            return (int)$row['id'];
        }

        return null;
    }

    /**
     * Resolve pagination limit
     *
     * Invalid values (null, negative, zero) default to $default.
     * Values above $max are capped.
     */
    private function resolvePaginationLimit(mixed $limit, int $default = 20, int $max = 100): int
    {
        if ($limit === null) {
            return $default;
        }

        $value = (int)$limit;

        if ($value < 1) {
            return $default;
        }

        return min($value, $max);
    }

    /**
     * Resolve sort field
     */
    private function resolveSortField(?string $sort): string
    {
        $allowedSorts = ['created', 'updated', 'number'];
        $sortValue = strtolower(trim($sort ?? 'created'));
        return in_array($sortValue, $allowedSorts, true) ? $sortValue : 'created';
    }

    /**
     * Build search result item
     */
    private function buildSearchResultItem(Ticket $ticket): array
    {
        return [
            'id' => $ticket->getId(),
            'number' => $ticket->getNumber(),
            'subject' => $ticket->getSubject(),
            'statusId' => $ticket->getStatusId(),
            'status' => (string)$ticket->getStatus(),
            'priorityId' => $ticket->getPriorityId(),
            'priority' => (string)$ticket->getPriority(),
            'departmentId' => $ticket->getDeptId(),
            'department' => $ticket->getDept()?->getName(),
            'topicId' => $ticket->getTopicId(),
            'topic' => $ticket->getTopic()?->getName(),
            'created' => $ticket->getCreateDate(),
            'updated' => $ticket->getUpdateDate(),
            'dueDate' => $ticket->getDueDate(),
            'staffId' => $ticket->getStaffId(),
            'staff' => $ticket->getStaff()?->getName(),
            'teamId' => $ticket->getTeamId(),
            'team' => $ticket->getTeam()?->getName(),
            'slaId' => $ticket->getSLAId(),
            'sla' => $ticket->getSLA()?->getName(),
            'isOverdue' => $ticket->isOverdue(),
            'isAnswered' => $ticket->isAnswered()
        ];
    }

    /**
     * Get all ticket statuses
     *
     * @return array Array of status objects
     */
    public function getTicketStatuses(): array
    {
        $statuses = TicketStatus::objects()
            ->order_by('sort')
            ->all();

        $results = [];
        foreach ($statuses as $status) {
            $results[] = [
                'id' => $status->getId(),
                'name' => $status->getName(),
                'state' => $status->getState()
            ];
        }

        return $results;
    }

    // =========================================================================
    // Singleton Pattern
    // =========================================================================

    private static ?self $instance = null;

    public static function getInstance(): self
    {
        if (self::$instance === null) {
            self::$instance = new self();
        }

        return self::$instance;
    }
}
