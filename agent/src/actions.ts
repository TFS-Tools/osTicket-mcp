import type { QuickAction } from './protocol.js';

export const DEFAULT_ACTIONS: QuickAction[] = [
  {
    id: 'suggest_solution',
    label: 'Lösung vorschlagen',
    prompt:
      'Nur Problem und Lösungsvorschlag für das aktuelle Ticket. Kein Status, kein Ersteller, keine Ticketnummer und kein Betreff wiederholen — das steht schon im Ticket. Nutzen Sie Tab-Kontext und bei Bedarf MCP. Zwei HTML-Blöcke: Problem, dann konkrete Schritte.',
    includeTabContext: true
  },
  {
    id: 'summarize_ticket',
    label: 'Ticket zusammenfassen',
    prompt:
      'Fassen Sie nur das technische Problem und einen Lösungsvorschlag zusammen. Status, Ersteller, Abteilung und andere Ticketköpfe weglassen. Tab-Kontext und MCP nur, wenn der sichtbare Thread nicht reicht.',
    includeTabContext: true
  },
  {
    id: 'draft_public_reply',
    label: 'Öffentliche Antwort entwerfen',
    prompt:
      'Entwerfen Sie eine höfliche öffentliche Antwort: kurz das Problem anerkennen, dann die Lösung oder den nächsten Schritt. Keinen Ticketstatus und keine internen Metadaten nennen. Danach das Antwortfeld mit browser_fill_form_fields füllen. Das Formular nicht absenden.',
    includeTabContext: true
  },
  {
    id: 'draft_internal_note',
    label: 'Interne Notiz entwerfen',
    prompt:
      'Entwerfen Sie eine knappe interne Notiz: technisches Problem und nächster Schritt. Ohne Status, Ersteller oder Ticketkopf. Falls ein Notizfeld existiert, mit browser_fill_form_fields füllen. Das Formular nicht absenden.',
    includeTabContext: true
  },
  {
    id: 'extract_next_steps',
    label: 'Nächste Schritte',
    prompt:
      'Nur die nächsten technischen Schritte aus dem aktuellen Ticket. Keine Wiederholung von Status, Ersteller oder Ticketkopf. Tab-Kontext und MCP nach Bedarf.',
    includeTabContext: true
  }
];

export function actionById(id: string, actions: QuickAction[] = DEFAULT_ACTIONS): QuickAction | undefined {
  return actions.find((action) => action.id === id);
}
