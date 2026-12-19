export const LOCALES = ['en', 'de', 'es', 'fr', 'it', 'pl', 'nl'] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'en';

export const LOCALE_LABELS: Record<Locale, string> = {
  en: 'English',
  de: 'Deutsch',
  es: 'Español',
  fr: 'Français',
  it: 'Italiano',
  pl: 'Polski',
  nl: 'Nederlands'
};

const en = {
  'app.name': 'osTicket Assistant',
  'lang.label': 'Language',
  'options.title': 'osTicket Assistant – Settings',
  'options.heading': 'osTicket Assistant',
  'options.intro': 'The add-on is a thin client. LLM and osTicket API keys stay on the agent server.',
  'options.langHint': 'Saved in this browser. Default is English.',
  'options.agentUrl': 'Agent base URL',
  'options.agentUrlHint':
    'Only the origin, without <code>/v1</code>. Example: <code>https://agent.example.internal:8788</code>',
  'options.token': 'Agent token',
  'options.tokenHint':
    'Token from the agent admin under <strong>API keys</strong>. The key decides which roles appear in the list.',
  'options.role': 'Role',
  'options.roleNeedCreds': 'Enter URL and token first',
  'options.roleHint':
    'After URL and token, the add-on asks the agent which roles this API key may use. Only allowed roles appear, no API paths.',
  'options.osTicketOrigin': 'osTicket staff origin',
  'options.pathPrefix': 'Staff path prefix',
  'options.autoApply': 'Apply form and ticket changes automatically (no confirmation)',
  'options.save': 'Save and grant permissions',
  'options.loadRoles': 'Refresh',
  'options.needCreds': 'Enter agent URL and token first.',
  'options.hostDenied': 'Host permission for the agent URL is missing.',
  'options.noRoles': 'No role for this API key. Assign a role in agent admin → API keys.',
  'options.rolesLoaded': '{n} role(s) loaded.',
  'options.rolesFailed': 'Could not load roles.',
  'options.pickRole': 'Please choose a role from the list.',
  'options.permMissing': 'Host permissions are missing. The agent or page tools may fail.',
  'options.permFailed': 'Permission request failed',
  'options.saved': 'Saved. The sidebar will reconnect.',
  'options.noRolesForKey': 'No role for this key',
  'options.loadingRoles': 'Loading roles…',
  'options.rolesLoadFailed': 'Could not load roles',
  'options.roleDefault': '{name} (default role)',
  'roles.tokenInvalid': 'Invalid token.',
  'roles.forbidden': 'This API key may not load roles.',
  'roles.http': 'Could not load roles (HTTP {status}).',
  'roles.unexpected': 'Unexpected response from the agent.',
  'sidebar.settings': 'Settings',
  'sidebar.clearChat': 'Clear chat',
  'sidebar.reload': 'Reload sidebar',
  'sidebar.close': 'Close sidebar',
  'sidebar.disconnected': 'Disconnected',
  'sidebar.connected': 'Connected',
  'sidebar.connecting': 'Connecting…',
  'sidebar.error': 'Error',
  'sidebar.model': 'Model',
  'sidebar.effort': 'Effort',
  'sidebar.modelDefault': 'Admin default',
  'sidebar.newAction': 'New quick command',
  'sidebar.actionName': 'Name',
  'sidebar.actionPrompt': 'Command',
  'sidebar.actionNamePh': 'e.g. Check priority',
  'sidebar.actionPromptPh': 'What the agent should do…',
  'sidebar.tabContext': 'Include current tab context',
  'sidebar.save': 'Save',
  'sidebar.cancel': 'Cancel',
  'sidebar.confirm': 'Confirm',
  'sidebar.allow': 'Allow',
  'sidebar.inputPh': 'Question about the current ticket…',
  'sidebar.send': 'Send',
  'sidebar.stop': 'Stop',
  'sidebar.working': 'Agent is working…',
  'sidebar.request': 'Request',
  'sidebar.showMore': 'Show more',
  'sidebar.showLess': 'Show less',
  'sidebar.applyReply': 'Into reply field',
  'sidebar.applyNote': 'Into internal note',
  'sidebar.removeAction': 'Remove “{label}”',
  'sidebar.addAction': 'Add quick command',
  'sidebar.maxActions': 'Maximum number reached',
  'sidebar.openFile': 'Open',
  'sidebar.toAgent': 'To agent',
  'sidebar.useAttachment':
    'Please download and review the attachment “{filename}” (file_id {fileId}) of the current ticket.',
  'sidebar.opened': 'Open: {names}',
  'sidebar.elapsedSec': '{sec} s',
  'sidebar.elapsedMin': '{min} min {sec} s',
  'bg.needAgentSettings': 'Set the agent URL and token in Settings',
  'bg.hostPermission': 'Host permission for the agent URL is missing. Save Settings and allow the permission.',
  'bg.noRole': 'This API key has no role. Assign a role in agent admin → API keys.',
  'bg.invalidUrl': 'Invalid agent URL',
  'bg.wsOpen': 'Could not open the WebSocket',
  'bg.wsError': 'WebSocket error',
  'bg.attachmentName': 'attachment-{fileId}'
} as const;

export type MessageKey = keyof typeof en;

type Dict = Record<MessageKey, string>;

const de: Dict = {
  'app.name': 'osTicket-Assistent',
  'lang.label': 'Sprache',
  'options.title': 'osTicket-Assistent – Einstellungen',
  'options.heading': 'osTicket-Assistent',
  'options.intro': 'Das Add-on ist ein schlanker Client. LLM- und osTicket-API-Keys bleiben auf dem Agent-Server.',
  'options.langHint': 'Wird in diesem Browser gespeichert. Standard ist Englisch.',
  'options.agentUrl': 'Agent-Basis-URL',
  'options.agentUrlHint':
    'Nur der Origin, ohne <code>/v1</code>. Beispiel: <code>https://agent.example.internal:8788</code>',
  'options.token': 'Agent-Token',
  'options.tokenHint':
    'Token aus dem Agent-Admin unter <strong>API-Keys</strong>. Der Key bestimmt, welche Rollen in der Liste erscheinen.',
  'options.role': 'Rolle',
  'options.roleNeedCreds': 'Zuerst URL und Token eintragen',
  'options.roleHint':
    'Nach URL und Token fragt das Add-on den Agent, welche Rollen dieser API-Key nutzen darf. Es erscheinen nur freigegebene Rollen, keine API-Pfade.',
  'options.osTicketOrigin': 'osTicket-Mitarbeiter-Origin',
  'options.pathPrefix': 'Staff-Pfadpräfix',
  'options.autoApply': 'Formular- und Ticketänderungen automatisch anwenden (ohne Rückfrage)',
  'options.save': 'Speichern und Berechtigungen erteilen',
  'options.loadRoles': 'Aktualisieren',
  'options.needCreds': 'Zuerst Agent-URL und Token eintragen.',
  'options.hostDenied': 'Host-Berechtigung für die Agent-URL fehlt.',
  'options.noRoles': 'Keine Rolle für diesen API-Key. Im Agent-Admin unter API-Keys eine Rolle zuweisen.',
  'options.rolesLoaded': '{n} Rolle(n) geladen.',
  'options.rolesFailed': 'Rollen konnten nicht geladen werden.',
  'options.pickRole': 'Bitte eine Rolle aus der Liste wählen.',
  'options.permMissing': 'Host-Berechtigungen fehlen. Agent oder Seiten-Tools können fehlschlagen.',
  'options.permFailed': 'Berechtigungsanfrage fehlgeschlagen',
  'options.saved': 'Gespeichert. Die Sidebar stellt die Verbindung neu her.',
  'options.noRolesForKey': 'Keine Rolle für diesen Key',
  'options.loadingRoles': 'Rollen werden geladen…',
  'options.rolesLoadFailed': 'Rollen konnten nicht geladen werden',
  'options.roleDefault': '{name} (Standardrolle)',
  'roles.tokenInvalid': 'Token ungültig.',
  'roles.forbidden': 'Dieser API-Key darf keine Rollen laden.',
  'roles.http': 'Rollen konnten nicht geladen werden (HTTP {status}).',
  'roles.unexpected': 'Unerwartete Antwort vom Agent.',
  'sidebar.settings': 'Einstellungen',
  'sidebar.clearChat': 'Chat leeren',
  'sidebar.reload': 'Sidebar neu laden',
  'sidebar.close': 'Sidebar schließen',
  'sidebar.disconnected': 'Getrennt',
  'sidebar.connected': 'Verbunden',
  'sidebar.connecting': 'Verbinden …',
  'sidebar.error': 'Fehler',
  'sidebar.model': 'Modell',
  'sidebar.effort': 'Aufwand',
  'sidebar.modelDefault': 'Admin-Standard',
  'sidebar.newAction': 'Neuer Quick-Befehl',
  'sidebar.actionName': 'Name',
  'sidebar.actionPrompt': 'Befehl',
  'sidebar.actionNamePh': 'z. B. Priorität prüfen',
  'sidebar.actionPromptPh': 'Was der Agent tun soll …',
  'sidebar.tabContext': 'Aktuellen Tab-Kontext mitsenden',
  'sidebar.save': 'Speichern',
  'sidebar.cancel': 'Abbrechen',
  'sidebar.confirm': 'Bestätigen',
  'sidebar.allow': 'Zulassen',
  'sidebar.inputPh': 'Frage zum aktuellen Ticket …',
  'sidebar.send': 'Senden',
  'sidebar.stop': 'Stopp',
  'sidebar.working': 'Agent arbeitet …',
  'sidebar.request': 'Anfrage',
  'sidebar.showMore': 'Mehr anzeigen',
  'sidebar.showLess': 'Weniger anzeigen',
  'sidebar.applyReply': 'Ins Antwortfeld',
  'sidebar.applyNote': 'In interne Notiz',
  'sidebar.removeAction': '„{label}“ entfernen',
  'sidebar.addAction': 'Quick-Befehl hinzufügen',
  'sidebar.maxActions': 'Maximale Anzahl erreicht',
  'sidebar.openFile': 'Öffnen',
  'sidebar.toAgent': 'An Agent',
  'sidebar.useAttachment':
    'Bitte den Anhang „{filename}“ (file_id {fileId}) des aktuellen Tickets herunterladen und auswerten.',
  'sidebar.opened': 'Geöffnet: {names}',
  'sidebar.elapsedSec': '{sec} s',
  'sidebar.elapsedMin': '{min} min {sec} s',
  'bg.needAgentSettings': 'Agent-URL und Token in den Einstellungen setzen',
  'bg.hostPermission':
    'Host-Berechtigung für die Agent-URL fehlt. Einstellungen speichern und die Berechtigung erlauben.',
  'bg.noRole': 'Dieser API-Key hat keine Rolle. Im Agent-Admin unter API-Keys eine Rolle zuweisen.',
  'bg.invalidUrl': 'Ungültige Agent-URL',
  'bg.wsOpen': 'WebSocket konnte nicht geöffnet werden',
  'bg.wsError': 'WebSocket-Fehler',
  'bg.attachmentName': 'anhang-{fileId}'
};

const es: Dict = {
  'app.name': 'Asistente osTicket',
  'lang.label': 'Idioma',
  'options.title': 'Asistente osTicket – Ajustes',
  'options.heading': 'Asistente osTicket',
  'options.intro': 'El complemento es un cliente ligero. Las claves de LLM y de osTicket permanecen en el servidor del agente.',
  'options.langHint': 'Se guarda en este navegador. El valor predeterminado es inglés.',
  'options.agentUrl': 'URL base del agente',
  'options.agentUrlHint':
    'Solo el origen, sin <code>/v1</code>. Ejemplo: <code>https://agent.example.internal:8788</code>',
  'options.token': 'Token del agente',
  'options.tokenHint':
    'Token del admin del agente en <strong>API-Keys</strong>. La clave determina qué roles aparecen en la lista.',
  'options.role': 'Rol',
  'options.roleNeedCreds': 'Introduzca primero la URL y el token',
  'options.roleHint':
    'Tras la URL y el token, el complemento pregunta al agente qué roles puede usar esta clave API. Solo aparecen roles permitidos, no rutas de API.',
  'options.osTicketOrigin': 'Origen del personal de osTicket',
  'options.pathPrefix': 'Prefijo de ruta del personal',
  'options.autoApply': 'Aplicar cambios de formulario y ticket automáticamente (sin confirmación)',
  'options.save': 'Guardar y conceder permisos',
  'options.loadRoles': 'Actualizar',
  'options.needCreds': 'Introduzca primero la URL del agente y el token.',
  'options.hostDenied': 'Falta el permiso de host para la URL del agente.',
  'options.noRoles': 'Ningún rol para esta clave API. Asigne un rol en el admin del agente → API-Keys.',
  'options.rolesLoaded': '{n} rol(es) cargado(s).',
  'options.rolesFailed': 'No se pudieron cargar los roles.',
  'options.pickRole': 'Elija un rol de la lista.',
  'options.permMissing': 'Faltan permisos de host. El agente o las herramientas de página pueden fallar.',
  'options.permFailed': 'La solicitud de permiso ha fallado',
  'options.saved': 'Guardado. La barra lateral volverá a conectar.',
  'options.noRolesForKey': 'Ningún rol para esta clave',
  'options.loadingRoles': 'Cargando roles…',
  'options.rolesLoadFailed': 'No se pudieron cargar los roles',
  'options.roleDefault': '{name} (rol predeterminado)',
  'roles.tokenInvalid': 'Token no válido.',
  'roles.forbidden': 'Esta clave API no puede cargar roles.',
  'roles.http': 'No se pudieron cargar los roles (HTTP {status}).',
  'roles.unexpected': 'Respuesta inesperada del agente.',
  'sidebar.settings': 'Ajustes',
  'sidebar.clearChat': 'Vaciar chat',
  'sidebar.reload': 'Recargar la barra lateral',
  'sidebar.close': 'Cerrar la barra lateral',
  'sidebar.disconnected': 'Desconectado',
  'sidebar.connected': 'Conectado',
  'sidebar.connecting': 'Conectando…',
  'sidebar.error': 'Error',
  'sidebar.model': 'Modelo',
  'sidebar.effort': 'Esfuerzo',
  'sidebar.modelDefault': 'Predeterminado del admin',
  'sidebar.newAction': 'Nuevo comando rápido',
  'sidebar.actionName': 'Nombre',
  'sidebar.actionPrompt': 'Comando',
  'sidebar.actionNamePh': 'p. ej. Comprobar prioridad',
  'sidebar.actionPromptPh': 'Qué debe hacer el agente…',
  'sidebar.tabContext': 'Incluir el contexto de la pestaña actual',
  'sidebar.save': 'Guardar',
  'sidebar.cancel': 'Cancelar',
  'sidebar.confirm': 'Confirmar',
  'sidebar.allow': 'Permitir',
  'sidebar.inputPh': 'Pregunta sobre el ticket actual…',
  'sidebar.send': 'Enviar',
  'sidebar.stop': 'Detener',
  'sidebar.working': 'El agente está trabajando…',
  'sidebar.request': 'Solicitud',
  'sidebar.showMore': 'Mostrar más',
  'sidebar.showLess': 'Mostrar menos',
  'sidebar.applyReply': 'Al campo de respuesta',
  'sidebar.applyNote': 'A nota interna',
  'sidebar.removeAction': 'Quitar “{label}”',
  'sidebar.addAction': 'Añadir comando rápido',
  'sidebar.maxActions': 'Número máximo alcanzado',
  'sidebar.openFile': 'Abrir',
  'sidebar.toAgent': 'Al agente',
  'sidebar.useAttachment':
    'Descargue y analice el adjunto “{filename}” (file_id {fileId}) del ticket actual.',
  'sidebar.opened': 'Abierto: {names}',
  'sidebar.elapsedSec': '{sec} s',
  'sidebar.elapsedMin': '{min} min {sec} s',
  'bg.needAgentSettings': 'Configure la URL del agente y el token en Ajustes',
  'bg.hostPermission':
    'Falta el permiso de host para la URL del agente. Guarde los ajustes y permita el permiso.',
  'bg.noRole': 'Esta clave API no tiene rol. Asigne un rol en el admin del agente → API-Keys.',
  'bg.invalidUrl': 'URL del agente no válida',
  'bg.wsOpen': 'No se pudo abrir el WebSocket',
  'bg.wsError': 'Error de WebSocket',
  'bg.attachmentName': 'adjunto-{fileId}'
};

const fr: Dict = {
  'app.name': 'Assistant osTicket',
  'lang.label': 'Langue',
  'options.title': 'Assistant osTicket – Paramètres',
  'options.heading': 'Assistant osTicket',
  'options.intro': 'L’extension est un client léger. Les clés LLM et osTicket restent sur le serveur agent.',
  'options.langHint': 'Enregistré dans ce navigateur. L’anglais est la langue par défaut.',
  'options.agentUrl': 'URL de base de l’agent',
  'options.agentUrlHint':
    'Uniquement l’origine, sans <code>/v1</code>. Exemple : <code>https://agent.example.internal:8788</code>',
  'options.token': 'Jeton de l’agent',
  'options.tokenHint':
    'Jeton de l’admin agent sous <strong>API-Keys</strong>. La clé détermine les rôles affichés.',
  'options.role': 'Rôle',
  'options.roleNeedCreds': 'Saisissez d’abord l’URL et le jeton',
  'options.roleHint':
    'Après l’URL et le jeton, l’extension demande à l’agent quels rôles cette clé API peut utiliser. Seuls les rôles autorisés apparaissent, pas les chemins d’API.',
  'options.osTicketOrigin': 'Origine du personnel osTicket',
  'options.pathPrefix': 'Préfixe de chemin staff',
  'options.autoApply': 'Appliquer automatiquement les modifications de formulaire et de ticket (sans confirmation)',
  'options.save': 'Enregistrer et accorder les autorisations',
  'options.loadRoles': 'Actualiser',
  'options.needCreds': 'Saisissez d’abord l’URL de l’agent et le jeton.',
  'options.hostDenied': 'L’autorisation d’hôte pour l’URL de l’agent est manquante.',
  'options.noRoles': 'Aucun rôle pour cette clé API. Attribuez un rôle dans l’admin agent → API-Keys.',
  'options.rolesLoaded': '{n} rôle(s) chargé(s).',
  'options.rolesFailed': 'Impossible de charger les rôles.',
  'options.pickRole': 'Veuillez choisir un rôle dans la liste.',
  'options.permMissing': 'Autorisations d’hôte manquantes. L’agent ou les outils de page peuvent échouer.',
  'options.permFailed': 'La demande d’autorisation a échoué',
  'options.saved': 'Enregistré. La barre latérale se reconnecte.',
  'options.noRolesForKey': 'Aucun rôle pour cette clé',
  'options.loadingRoles': 'Chargement des rôles…',
  'options.rolesLoadFailed': 'Impossible de charger les rôles',
  'options.roleDefault': '{name} (rôle par défaut)',
  'roles.tokenInvalid': 'Jeton invalide.',
  'roles.forbidden': 'Cette clé API ne peut pas charger les rôles.',
  'roles.http': 'Impossible de charger les rôles (HTTP {status}).',
  'roles.unexpected': 'Réponse inattendue de l’agent.',
  'sidebar.settings': 'Paramètres',
  'sidebar.clearChat': 'Vider le chat',
  'sidebar.reload': 'Recharger la barre latérale',
  'sidebar.close': 'Fermer la barre latérale',
  'sidebar.disconnected': 'Déconnecté',
  'sidebar.connected': 'Connecté',
  'sidebar.connecting': 'Connexion…',
  'sidebar.error': 'Erreur',
  'sidebar.model': 'Modèle',
  'sidebar.effort': 'Effort',
  'sidebar.modelDefault': 'Défaut admin',
  'sidebar.newAction': 'Nouvelle commande rapide',
  'sidebar.actionName': 'Nom',
  'sidebar.actionPrompt': 'Commande',
  'sidebar.actionNamePh': 'p. ex. Vérifier la priorité',
  'sidebar.actionPromptPh': 'Ce que l’agent doit faire…',
  'sidebar.tabContext': 'Inclure le contexte de l’onglet actuel',
  'sidebar.save': 'Enregistrer',
  'sidebar.cancel': 'Annuler',
  'sidebar.confirm': 'Confirmer',
  'sidebar.allow': 'Autoriser',
  'sidebar.inputPh': 'Question sur le ticket actuel…',
  'sidebar.send': 'Envoyer',
  'sidebar.stop': 'Arrêter',
  'sidebar.working': 'L’agent travaille…',
  'sidebar.request': 'Requête',
  'sidebar.showMore': 'Afficher plus',
  'sidebar.showLess': 'Afficher moins',
  'sidebar.applyReply': 'Dans le champ de réponse',
  'sidebar.applyNote': 'Dans une note interne',
  'sidebar.removeAction': 'Supprimer « {label} »',
  'sidebar.addAction': 'Ajouter une commande rapide',
  'sidebar.maxActions': 'Nombre maximal atteint',
  'sidebar.openFile': 'Ouvrir',
  'sidebar.toAgent': 'À l’agent',
  'sidebar.useAttachment':
    'Veuillez télécharger et analyser la pièce jointe « {filename} » (file_id {fileId}) du ticket actuel.',
  'sidebar.opened': 'Ouvert : {names}',
  'sidebar.elapsedSec': '{sec} s',
  'sidebar.elapsedMin': '{min} min {sec} s',
  'bg.needAgentSettings': 'Définissez l’URL de l’agent et le jeton dans les paramètres',
  'bg.hostPermission':
    'Autorisation d’hôte manquante pour l’URL de l’agent. Enregistrez les paramètres et accordez l’autorisation.',
  'bg.noRole': 'Cette clé API n’a pas de rôle. Attribuez un rôle dans l’admin agent → API-Keys.',
  'bg.invalidUrl': 'URL d’agent invalide',
  'bg.wsOpen': 'Impossible d’ouvrir le WebSocket',
  'bg.wsError': 'Erreur WebSocket',
  'bg.attachmentName': 'piece-jointe-{fileId}'
};

const it: Dict = {
  'app.name': 'Assistente osTicket',
  'lang.label': 'Lingua',
  'options.title': 'Assistente osTicket – Impostazioni',
  'options.heading': 'Assistente osTicket',
  'options.intro': 'Il componente è un client leggero. Le chiavi LLM e osTicket restano sul server agent.',
  'options.langHint': 'Salvato in questo browser. L’inglese è l’impostazione predefinita.',
  'options.agentUrl': 'URL di base dell’agent',
  'options.agentUrlHint':
    'Solo l’origine, senza <code>/v1</code>. Esempio: <code>https://agent.example.internal:8788</code>',
  'options.token': 'Token dell’agent',
  'options.tokenHint':
    'Token dall’admin agent in <strong>API-Keys</strong>. La chiave determina quali ruoli appaiono nell’elenco.',
  'options.role': 'Ruolo',
  'options.roleNeedCreds': 'Inserire prima URL e token',
  'options.roleHint':
    'Dopo URL e token, il componente chiede all’agent quali ruoli può usare questa chiave API. Appaiono solo i ruoli consentiti, non i percorsi API.',
  'options.osTicketOrigin': 'Origine staff osTicket',
  'options.pathPrefix': 'Prefisso percorso staff',
  'options.autoApply': 'Applica automaticamente le modifiche a moduli e ticket (senza conferma)',
  'options.save': 'Salva e concedi i permessi',
  'options.loadRoles': 'Aggiorna',
  'options.needCreds': 'Inserire prima URL dell’agent e token.',
  'options.hostDenied': 'Manca il permesso host per l’URL dell’agent.',
  'options.noRoles': 'Nessun ruolo per questa chiave API. Assegnare un ruolo in admin agent → API-Keys.',
  'options.rolesLoaded': '{n} ruolo/i caricato/i.',
  'options.rolesFailed': 'Impossibile caricare i ruoli.',
  'options.pickRole': 'Selezionare un ruolo dall’elenco.',
  'options.permMissing': 'Permessi host mancanti. L’agent o gli strumenti della pagina potrebbero non funzionare.',
  'options.permFailed': 'Richiesta di permesso non riuscita',
  'options.saved': 'Salvato. La barra laterale si ricollega.',
  'options.noRolesForKey': 'Nessun ruolo per questa chiave',
  'options.loadingRoles': 'Caricamento ruoli…',
  'options.rolesLoadFailed': 'Impossibile caricare i ruoli',
  'options.roleDefault': '{name} (ruolo predefinito)',
  'roles.tokenInvalid': 'Token non valido.',
  'roles.forbidden': 'Questa chiave API non può caricare i ruoli.',
  'roles.http': 'Impossibile caricare i ruoli (HTTP {status}).',
  'roles.unexpected': 'Risposta imprevista dall’agent.',
  'sidebar.settings': 'Impostazioni',
  'sidebar.clearChat': 'Svuota chat',
  'sidebar.reload': 'Ricarica la barra laterale',
  'sidebar.close': 'Chiudi la barra laterale',
  'sidebar.disconnected': 'Disconnesso',
  'sidebar.connected': 'Connesso',
  'sidebar.connecting': 'Connessione…',
  'sidebar.error': 'Errore',
  'sidebar.model': 'Modello',
  'sidebar.effort': 'Sforzo',
  'sidebar.modelDefault': 'Predefinito admin',
  'sidebar.newAction': 'Nuovo comando rapido',
  'sidebar.actionName': 'Nome',
  'sidebar.actionPrompt': 'Comando',
  'sidebar.actionNamePh': 'es. Controlla priorità',
  'sidebar.actionPromptPh': 'Cosa deve fare l’agent…',
  'sidebar.tabContext': 'Includi il contesto della scheda corrente',
  'sidebar.save': 'Salva',
  'sidebar.cancel': 'Annulla',
  'sidebar.confirm': 'Conferma',
  'sidebar.allow': 'Consenti',
  'sidebar.inputPh': 'Domanda sul ticket corrente…',
  'sidebar.send': 'Invia',
  'sidebar.stop': 'Stop',
  'sidebar.working': 'L’agent sta lavorando…',
  'sidebar.request': 'Richiesta',
  'sidebar.showMore': 'Mostra di più',
  'sidebar.showLess': 'Mostra meno',
  'sidebar.applyReply': 'Nel campo risposta',
  'sidebar.applyNote': 'In nota interna',
  'sidebar.removeAction': 'Rimuovi “{label}”',
  'sidebar.addAction': 'Aggiungi comando rapido',
  'sidebar.maxActions': 'Numero massimo raggiunto',
  'sidebar.openFile': 'Apri',
  'sidebar.toAgent': 'All’agent',
  'sidebar.useAttachment':
    'Scarica e analizza l’allegato “{filename}” (file_id {fileId}) del ticket corrente.',
  'sidebar.opened': 'Aperto: {names}',
  'sidebar.elapsedSec': '{sec} s',
  'sidebar.elapsedMin': '{min} min {sec} s',
  'bg.needAgentSettings': 'Impostare URL dell’agent e token nelle Impostazioni',
  'bg.hostPermission':
    'Manca il permesso host per l’URL dell’agent. Salvare le impostazioni e concedere il permesso.',
  'bg.noRole': 'Questa chiave API non ha un ruolo. Assegnare un ruolo in admin agent → API-Keys.',
  'bg.invalidUrl': 'URL agent non valido',
  'bg.wsOpen': 'Impossibile aprire il WebSocket',
  'bg.wsError': 'Errore WebSocket',
  'bg.attachmentName': 'allegato-{fileId}'
};

const pl: Dict = {
  'app.name': 'Asystent osTicket',
  'lang.label': 'Język',
  'options.title': 'Asystent osTicket – Ustawienia',
  'options.heading': 'Asystent osTicket',
  'options.intro': 'Dodatek jest lekkim klientem. Klucze LLM i osTicket zostają na serwerze agenta.',
  'options.langHint': 'Zapisane w tej przeglądarce. Domyślnie angielski.',
  'options.agentUrl': 'Bazowy URL agenta',
  'options.agentUrlHint':
    'Tylko origin, bez <code>/v1</code>. Przykład: <code>https://agent.example.internal:8788</code>',
  'options.token': 'Token agenta',
  'options.tokenHint':
    'Token z admina agenta w <strong>API-Keys</strong>. Klucz określa, które role pojawią się na liście.',
  'options.role': 'Rola',
  'options.roleNeedCreds': 'Najpierw wpisz URL i token',
  'options.roleHint':
    'Po URL i tokenie dodatek pyta agenta, których ról może używać ten klucz API. Widać tylko dozwolone role, bez ścieżek API.',
  'options.osTicketOrigin': 'Origin personelu osTicket',
  'options.pathPrefix': 'Prefiks ścieżki personelu',
  'options.autoApply': 'Automatycznie stosuj zmiany formularza i zgłoszenia (bez potwierdzenia)',
  'options.save': 'Zapisz i przyznaj uprawnienia',
  'options.loadRoles': 'Odśwież',
  'options.needCreds': 'Najpierw wpisz URL agenta i token.',
  'options.hostDenied': 'Brak uprawnienia hosta dla URL agenta.',
  'options.noRoles': 'Brak roli dla tego klucza API. Przypisz rolę w adminie agenta → API-Keys.',
  'options.rolesLoaded': 'Załadowano ról: {n}.',
  'options.rolesFailed': 'Nie udało się załadować ról.',
  'options.pickRole': 'Wybierz rolę z listy.',
  'options.permMissing': 'Brak uprawnień hosta. Agent lub narzędzia strony mogą nie działać.',
  'options.permFailed': 'Żądanie uprawnienia nie powiodło się',
  'options.saved': 'Zapisano. Pasek boczny połączy się ponownie.',
  'options.noRolesForKey': 'Brak roli dla tego klucza',
  'options.loadingRoles': 'Ładowanie ról…',
  'options.rolesLoadFailed': 'Nie udało się załadować ról',
  'options.roleDefault': '{name} (rola domyślna)',
  'roles.tokenInvalid': 'Nieprawidłowy token.',
  'roles.forbidden': 'Ten klucz API nie może ładować ról.',
  'roles.http': 'Nie udało się załadować ról (HTTP {status}).',
  'roles.unexpected': 'Nieoczekiwana odpowiedź agenta.',
  'sidebar.settings': 'Ustawienia',
  'sidebar.clearChat': 'Wyczyść czat',
  'sidebar.reload': 'Odśwież pasek boczny',
  'sidebar.close': 'Zamknij pasek boczny',
  'sidebar.disconnected': 'Rozłączono',
  'sidebar.connected': 'Połączono',
  'sidebar.connecting': 'Łączenie…',
  'sidebar.error': 'Błąd',
  'sidebar.model': 'Model',
  'sidebar.effort': 'Nakład',
  'sidebar.modelDefault': 'Domyślny admina',
  'sidebar.newAction': 'Nowa szybka komenda',
  'sidebar.actionName': 'Nazwa',
  'sidebar.actionPrompt': 'Polecenie',
  'sidebar.actionNamePh': 'np. Sprawdź priorytet',
  'sidebar.actionPromptPh': 'Co agent ma zrobić…',
  'sidebar.tabContext': 'Dołącz kontekst bieżącej karty',
  'sidebar.save': 'Zapisz',
  'sidebar.cancel': 'Anuluj',
  'sidebar.confirm': 'Potwierdź',
  'sidebar.allow': 'Zezwól',
  'sidebar.inputPh': 'Pytanie o bieżące zgłoszenie…',
  'sidebar.send': 'Wyślij',
  'sidebar.stop': 'Stop',
  'sidebar.working': 'Agent pracuje…',
  'sidebar.request': 'Zapytanie',
  'sidebar.showMore': 'Pokaż więcej',
  'sidebar.showLess': 'Pokaż mniej',
  'sidebar.applyReply': 'Do pola odpowiedzi',
  'sidebar.applyNote': 'Do notatki wewnętrznej',
  'sidebar.removeAction': 'Usuń „{label}”',
  'sidebar.addAction': 'Dodaj szybką komendę',
  'sidebar.maxActions': 'Osiągnięto maksymalną liczbę',
  'sidebar.openFile': 'Otwórz',
  'sidebar.toAgent': 'Do agenta',
  'sidebar.useAttachment':
    'Pobierz i przeanalizuj załącznik „{filename}” (file_id {fileId}) bieżącego zgłoszenia.',
  'sidebar.opened': 'Otwarte: {names}',
  'sidebar.elapsedSec': '{sec} s',
  'sidebar.elapsedMin': '{min} min {sec} s',
  'bg.needAgentSettings': 'Ustaw URL agenta i token w Ustawieniach',
  'bg.hostPermission':
    'Brak uprawnienia hosta dla URL agenta. Zapisz ustawienia i zezwól na uprawnienie.',
  'bg.noRole': 'Ten klucz API nie ma roli. Przypisz rolę w adminie agenta → API-Keys.',
  'bg.invalidUrl': 'Nieprawidłowy URL agenta',
  'bg.wsOpen': 'Nie można otworzyć WebSocketu',
  'bg.wsError': 'Błąd WebSocket',
  'bg.attachmentName': 'zalacznik-{fileId}'
};

const nl: Dict = {
  'app.name': 'osTicket-assistent',
  'lang.label': 'Taal',
  'options.title': 'osTicket-assistent – Instellingen',
  'options.heading': 'osTicket-assistent',
  'options.intro': 'De add-on is een dunne client. LLM- en osTicket-API-sleutels blijven op de agentserver.',
  'options.langHint': 'Opgeslagen in deze browser. Standaard is Engels.',
  'options.agentUrl': 'Agent-basis-URL',
  'options.agentUrlHint':
    'Alleen de origin, zonder <code>/v1</code>. Voorbeeld: <code>https://agent.example.internal:8788</code>',
  'options.token': 'Agent-token',
  'options.tokenHint':
    'Token uit het agent-beheer onder <strong>API-Keys</strong>. De sleutel bepaalt welke rollen in de lijst staan.',
  'options.role': 'Rol',
  'options.roleNeedCreds': 'Vul eerst URL en token in',
  'options.roleHint':
    'Na URL en token vraagt de add-on de agent welke rollen deze API-sleutel mag gebruiken. Alleen toegestane rollen verschijnen, geen API-paden.',
  'options.osTicketOrigin': 'osTicket-medewerkerorigin',
  'options.pathPrefix': 'Staff-padprefix',
  'options.autoApply': 'Formulier- en ticketwijzigingen automatisch toepassen (zonder bevestiging)',
  'options.save': 'Opslaan en machtigingen verlenen',
  'options.loadRoles': 'Vernieuwen',
  'options.needCreds': 'Vul eerst agent-URL en token in.',
  'options.hostDenied': 'Hostmachtiging voor de agent-URL ontbreekt.',
  'options.noRoles': 'Geen rol voor deze API-sleutel. Wijs een rol toe in agent-beheer → API-Keys.',
  'options.rolesLoaded': '{n} rol(len) geladen.',
  'options.rolesFailed': 'Rollen konden niet worden geladen.',
  'options.pickRole': 'Kies een rol uit de lijst.',
  'options.permMissing': 'Hostmachtigingen ontbreken. Agent of paginatools kunnen mislukken.',
  'options.permFailed': 'Machtigingsaanvraag mislukt',
  'options.saved': 'Opgeslagen. De zijbalk maakt opnieuw verbinding.',
  'options.noRolesForKey': 'Geen rol voor deze sleutel',
  'options.loadingRoles': 'Rollen worden geladen…',
  'options.rolesLoadFailed': 'Rollen konden niet worden geladen',
  'options.roleDefault': '{name} (standaardrol)',
  'roles.tokenInvalid': 'Ongeldig token.',
  'roles.forbidden': 'Deze API-sleutel mag geen rollen laden.',
  'roles.http': 'Rollen konden niet worden geladen (HTTP {status}).',
  'roles.unexpected': 'Onverwacht antwoord van de agent.',
  'sidebar.settings': 'Instellingen',
  'sidebar.clearChat': 'Chat legen',
  'sidebar.reload': 'Zijbalk vernieuwen',
  'sidebar.close': 'Zijbalk sluiten',
  'sidebar.disconnected': 'Verbroken',
  'sidebar.connected': 'Verbonden',
  'sidebar.connecting': 'Verbinden…',
  'sidebar.error': 'Fout',
  'sidebar.model': 'Model',
  'sidebar.effort': 'Inspanning',
  'sidebar.modelDefault': 'Admin-standaard',
  'sidebar.newAction': 'Nieuwe snelle opdracht',
  'sidebar.actionName': 'Naam',
  'sidebar.actionPrompt': 'Opdracht',
  'sidebar.actionNamePh': 'bijv. Prioriteit controleren',
  'sidebar.actionPromptPh': 'Wat de agent moet doen…',
  'sidebar.tabContext': 'Huidige tabbladcontext meesturen',
  'sidebar.save': 'Opslaan',
  'sidebar.cancel': 'Annuleren',
  'sidebar.confirm': 'Bevestigen',
  'sidebar.allow': 'Toestaan',
  'sidebar.inputPh': 'Vraag over het huidige ticket…',
  'sidebar.send': 'Verzenden',
  'sidebar.stop': 'Stop',
  'sidebar.working': 'Agent is bezig…',
  'sidebar.request': 'Verzoek',
  'sidebar.showMore': 'Meer tonen',
  'sidebar.showLess': 'Minder tonen',
  'sidebar.applyReply': 'Naar antwoordveld',
  'sidebar.applyNote': 'Naar interne notitie',
  'sidebar.removeAction': '“{label}” verwijderen',
  'sidebar.addAction': 'Snelle opdracht toevoegen',
  'sidebar.maxActions': 'Maximumaantal bereikt',
  'sidebar.openFile': 'Openen',
  'sidebar.toAgent': 'Naar agent',
  'sidebar.useAttachment':
    'Download en beoordeel de bijlage “{filename}” (file_id {fileId}) van het huidige ticket.',
  'sidebar.opened': 'Geopend: {names}',
  'sidebar.elapsedSec': '{sec} s',
  'sidebar.elapsedMin': '{min} min {sec} s',
  'bg.needAgentSettings': 'Stel agent-URL en token in bij Instellingen',
  'bg.hostPermission':
    'Hostmachtiging voor de agent-URL ontbreekt. Sla Instellingen op en sta de machtiging toe.',
  'bg.noRole': 'Deze API-sleutel heeft geen rol. Wijs een rol toe in agent-beheer → API-Keys.',
  'bg.invalidUrl': 'Ongeldige agent-URL',
  'bg.wsOpen': 'WebSocket kon niet worden geopend',
  'bg.wsError': 'WebSocket-fout',
  'bg.attachmentName': 'bijlage-{fileId}'
};

const TABLES: Record<Locale, Dict> = { en, de, es, fr, it, pl, nl };

export type MessageVars = Record<string, string | number>;
export type Translator = (key: MessageKey, vars?: MessageVars) => string;

export function parseLocale(raw: string | undefined | null): Locale {
  const value = (raw ?? '').trim().toLowerCase().slice(0, 2);
  return (LOCALES as readonly string[]).includes(value) ? (value as Locale) : DEFAULT_LOCALE;
}

function interpolate(template: string, vars?: MessageVars): string {
  if (!vars) {
    return template;
  }
  return template.replace(/\{(\w+)\}/g, (full, name: string) =>
    vars[name] === undefined ? full : String(vars[name])
  );
}

export function makeT(lang: Locale): Translator {
  const table = TABLES[lang] ?? en;
  return (key, vars) => interpolate(table[key] ?? en[key] ?? key, vars);
}

export function fillLocaleSelect(select: HTMLSelectElement, selected: Locale): void {
  select.replaceChildren();
  for (const code of LOCALES) {
    const option = document.createElement('option');
    option.value = code;
    option.textContent = LOCALE_LABELS[code];
    select.append(option);
  }
  select.value = selected;
}

export function translateRolesError(t: Translator, error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error) {
    const rec = error as { code: string; status?: number };
    if (rec.code === 'http') {
      return t('roles.http', { status: String(rec.status ?? 0) });
    }
    if (rec.code === 'token_invalid') {
      return t('roles.tokenInvalid');
    }
    if (rec.code === 'forbidden') {
      return t('roles.forbidden');
    }
    if (rec.code === 'unexpected') {
      return t('roles.unexpected');
    }
  }
  return error instanceof Error && error.message && error.message !== error.name
    ? error.message
    : t('options.rolesFailed');
}

const INLINE_HTML_TAGS = new Set(['CODE', 'STRONG', 'EM', 'B']);

function cloneSafeInline(source: Node, doc: Document): DocumentFragment {
  const frag = doc.createDocumentFragment();
  for (const child of Array.from(source.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      frag.append(doc.createTextNode(child.nodeValue ?? ''));
      continue;
    }
    if (child.nodeType !== Node.ELEMENT_NODE) {
      continue;
    }
    const el = child as Element;
    const tag = el.tagName.toUpperCase();
    if (!INLINE_HTML_TAGS.has(tag)) {
      frag.append(cloneSafeInline(el, doc));
      continue;
    }
    const copy = doc.createElement(tag.toLowerCase());
    copy.append(cloneSafeInline(el, doc));
    frag.append(copy);
  }
  return frag;
}

/** Set static i18n markup (`code` / `strong` / `em`) without assigning innerHTML. */
function setSafeInlineHtml(target: Element, html: string): void {
  const parsed = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html');
  const root = parsed.body.firstElementChild;
  if (!root) {
    target.replaceChildren(target.ownerDocument.createTextNode(html));
    return;
  }
  target.replaceChildren(cloneSafeInline(root, target.ownerDocument));
}

export function applyDom(root: ParentNode, t: Translator): void {
  root.querySelectorAll('[data-i18n]').forEach((node) => {
    const key = node.getAttribute('data-i18n');
    if (key) {
      node.textContent = t(key as MessageKey);
    }
  });
  root.querySelectorAll('[data-i18n-html]').forEach((node) => {
    const key = node.getAttribute('data-i18n-html');
    if (key) {
      setSafeInlineHtml(node, t(key as MessageKey));
    }
  });
  root.querySelectorAll('[data-i18n-placeholder]').forEach((node) => {
    const key = node.getAttribute('data-i18n-placeholder');
    if (key && (node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement)) {
      node.placeholder = t(key as MessageKey);
    }
  });
  root.querySelectorAll('[data-i18n-title]').forEach((node) => {
    const key = node.getAttribute('data-i18n-title');
    if (key) {
      node.setAttribute('title', t(key as MessageKey));
    }
  });
  root.querySelectorAll('[data-i18n-aria]').forEach((node) => {
    const key = node.getAttribute('data-i18n-aria');
    if (key) {
      node.setAttribute('aria-label', t(key as MessageKey));
    }
  });
}
