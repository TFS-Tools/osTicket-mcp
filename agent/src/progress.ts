const TOOL_LABELS: Record<string, string> = {
  osticket_get_ticket: 'Ticket wird geladen',
  osticket_get_tickets: 'Tickets werden geladen',
  osticket_list_tickets: 'Ticketliste wird abgefragt',
  osticket_search_tickets: 'Tickets werden gesucht',
  osticket_search_tickets_bulk: 'Tickets werden durchsucht',
  osticket_get_stats: 'Statistik wird geladen',
  osticket_analyze_ticket_stats: 'Ticketstatistik wird ausgewertet',
  osticket_create_ticket: 'Ticket wird erstellt',
  osticket_update_ticket: 'Ticket wird aktualisiert',
  osticket_download_attachment: 'Anhang wird heruntergeladen',
  osticket_get_parent_ticket: 'Elternticket wird geladen',
  osticket_get_child_tickets: 'Untertickets werden geladen',
  osticket_create_subticket_link: 'Unterticket-Verknüpfung wird gesetzt',
  osticket_unlink_subticket: 'Unterticket-Verknüpfung wird gelöst',
  osticket_list_kb_articles: 'Wissensdatenbank wird durchsucht',
  osticket_get_kb_article: 'FAQ-Artikel wird geladen',
  osticket_list_kb_categories: 'FAQ-Kategorien werden geladen',
  osticket_create_kb_article: 'FAQ-Artikel wird erstellt',
  osticket_update_kb_article: 'FAQ-Artikel wird aktualisiert',
  browser_get_tab_context: 'Ticket-Seite wird gelesen',
  browser_fill_form_fields: 'Formularfelder werden ausgefüllt',
  readToolCall: 'Datei wird gelesen',
  writeToolCall: 'Datei wird geschrieben',
  editToolCall: 'Datei wird bearbeitet',
  grepToolCall: 'Dateien werden durchsucht',
  globToolCall: 'Dateien werden gesucht',
  shellToolCall: 'Befehl wird ausgeführt',
  read: 'Datei wird gelesen',
  write: 'Datei wird geschrieben',
  edit: 'Datei wird bearbeitet',
  grep: 'Dateien werden durchsucht',
  glob: 'Dateien werden gesucht',
  shell: 'Befehl wird ausgeführt'
};

export function progressLabel(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    return 'Arbeitet …';
  }
  const first = trimmed.split(/\s+/u)[0] ?? trimmed;
  const mapped = TOOL_LABELS[first] ?? TOOL_LABELS[trimmed];
  if (mapped && trimmed !== first) {
    const rest = trimmed.slice(first.length).trim();
    return rest ? `${mapped}: ${rest}` : mapped;
  }
  return mapped ?? trimmed;
}
