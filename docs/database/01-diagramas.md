# B. Diagramas de relacionamentos

Gerados a partir das FKs reais do DEV (16/12/2026). Cardinalidade: `||--o{` = um para muitos; `|o--o|` = zero ou um. Colunas listadas são só as que importam para entender a relação.

## B1. Núcleo: competição, inscrições, pessoas e partidas

```mermaid
erDiagram
    competition_organizers ||--o{ championships : "organizer_id (private)"
    championships ||--o{ seasons : "championship_id"
    seasons ||--o{ disputes : "season_id"
    disputes ||--|| dispute_administration : "status/visibilidade (private)"
    teams ||--o{ registrations : "team_id"
    disputes ||--o{ registrations : "dispute_id"
    registrations ||--o{ roster_entries : "(registration_id, dispute_id)"
    registrations ||--o{ staff_entries : "(registration_id, dispute_id)"
    persons ||--o| athletes : "person_id (private)"
    persons ||--o| coaches : "person_id"
    athletes ||--o{ roster_entries : "person_id"
    coaches ||--o{ staff_entries : "person_id"
    disputes ||--o{ games : "dispute_id"
    registrations ||--o{ games : "home (registration_id, dispute_id)"
    registrations ||--o{ games : "away (registration_id, dispute_id)"
    games ||--o| game_sheets : "game_id"
    game_sheets ||--o{ game_sheet_entries : "game_id"
    roster_entries ||--o{ game_sheet_entries : "roster_entry_id"
    persons ||--o{ game_sheet_entries : "person_id"
    games ||--o{ game_official_assignments : "game_id (private)"
    game_officials ||--o{ game_official_assignments : "official_id (private)"

    championships {
        uuid id PK
        text name
        uuid organizer_id
    }
    seasons {
        uuid id PK
        int year
    }
    disputes {
        uuid id PK
        text gender
        text category
        text division
    }
    registrations {
        uuid id PK
        uuid dispute_id
        uuid team_id
        text name
    }
    persons {
        uuid id PK
        text name
        text nickname
        int public_birth_year
    }
    athletes {
        uuid person_id PK
        text sex
        date birth_date
        text federation_registration
    }
    roster_entries {
        uuid id PK
        uuid person_id
        text jersey
        timestamptz started_at
        timestamptz ended_at
    }
    staff_entries {
        uuid id PK
        uuid person_id
        text role
        timestamptz ended_at
    }
    games {
        uuid id PK
        date scheduled_date
        text venue
        text state
        int version
    }
    game_sheets {
        uuid game_id PK
        jsonb document
        jsonb staff_snapshot
        bool confirmed
        int version
    }
    game_sheet_entries {
        uuid game_id PK
        uuid roster_entry_id PK
        uuid registration_id
        text side
        text jersey
    }
    game_official_assignments {
        uuid game_id PK
        text role PK
        uuid official_id
        text name_snapshot
    }
```

Pontos de leitura:

- `registration_id` aponta para a **inscrição da equipe** (`public.registrations`). O registro federativo do atleta é `private.athletes.federation_registration`, alcançado por `person_id`.
- A camisa é do vínculo (`roster_entries.jersey`) e da ocasião (`game_sheet_entries.jersey`, `game_publication_entries.jersey`), nunca da pessoa.
- As FKs compostas `(registration_id, dispute_id)` garantem que elenco, comissão e partidas não misturem disputas.

## B2. Súmula: tabelas e documento JSONB

```mermaid
flowchart LR
    G[public.games] -->|1:0..1| S[public.game_sheets]
    S -->|document| D[(document jsonb)]
    D --> P["participants[]<br/>rosterEntryId, side, jersey, played, starter"]
    D --> ST["staff.home / staff.away<br/>captainRosterEntryId, coachStaffEntryId, assistantStaffEntryId"]
    D --> E["events[]<br/>id, side, period, target, code,<br/>actorId?, successorId?, playerRosterEntryId?"]
    D --> M["formatVersion (2 ou ausente), rulesVersion FIBA_2024, periods"]
    S -->|staff_snapshot| SS["home/away: nomes e ids de técnico, assistente, capitão"]
    S -->|"projeção relacional"| GE[public.game_sheet_entries]
    P -. rosterEntryId .-> R[public.roster_entries]
    ST -. coachStaffEntryId .-> SE[public.staff_entries]
    S -->|compute_sheet_facts| F["fatos derivados<br/>teams: points, periods[], foulsByPeriod[], freeMade/Taken, coachB/C, coachStatus<br/>players[]: points, two, three, free, fouls, technical, unsportsmanlike, status, starter, captain"]
```

## B3. Publicação de partidas e projeções públicas

```mermaid
erDiagram
    games ||--o{ publication_sources : "bound_game_id"
    game_sheets ||--o| publication_sources : "kind=sheet"
    pdf_sources ||--o| publication_sources : "kind=pdf"
    publication_sources ||--o{ game_publication_versions : "(source_kind, source_id, game_id)"
    games ||--o{ game_publication_versions : "game_id"
    game_publication_versions ||--o{ game_publication_entries : "(game_id, version)"
    game_publication_versions ||--o| game_publication_secondary_sources : "PDF + súmula"
    game_publication_versions ||--o| published_games : "versão vigente"
    game_publication_entries ||--o{ published_player_games : "(game_id, version, person_id)"
    statistics_publication_versions ||--o{ statistics_publication_changes : "(dispute_id, version)"
    game_publication_versions ||--o{ statistics_publication_changes : "(game_id, publication_version)"
    statistics_publication_versions ||--o| published_statistics : "head da disputa"
    game_publication_versions ||--o{ published_statistics_games : "(game_id, publication_version)"
    statistics_publication_versions ||--o{ published_player_games : "(dispute_id, statistics_version)"
    games ||--o| game_visibility_heads : "draft | published"
```

Fluxo de propagação (tudo na mesma transação de `publish_sheet_game`/`publish_pdf_game`):

```mermaid
sequenceDiagram
    participant W as Worker
    participant P as private.publish_sheet_game
    participant V as game_publication_versions/entries
    participant PG as public.published_games
    participant T as triggers
    participant ST as statistics_* / published_player_games
    W->>P: requestId, gameVersion, basePublicationVersion, source{document}
    P->>P: admin + recibo + locks (comando → campeonato → jogo)
    P->>P: validate_sheet_document + final_sheet_facts
    P->>V: nova versão imutável (snapshot público + documento congelado)
    P->>PG: upsert versão vigente
    PG->>T: confirmed_game_statistics / confirmed_player_games / first_dispute_result
    T->>ST: nova statistics_publication_version, changes, head, linhas por atleta
    T->>T: disputa planned → in_progress (auditoria first_result)
    P-->>W: ACK
```

## B4. Regulamento, ocorrências, desistências e classificação pública

```mermaid
erDiagram
    disputes ||--o| regulation_drafts : "rascunho"
    disputes ||--o{ regulation_versions : "(dispute_id, version)"
    regulation_versions ||--o| regulation_heads : "vigente"
    regulation_versions ||--o{ regulation_registration_links : "inscrições consideradas"
    regulation_versions ||--o{ regulation_game_links : "jogos + publication_version"
    disputes ||--o| competition_setups : "campeonato flexível"
    competition_setups ||--o{ competition_setup_versions : "histórico"
    games ||--o| game_occurrence_records : "W.O./decisão"
    game_occurrence_records ||--o{ game_occurrence_versions : "(id, version)"
    regulation_versions ||--o{ game_occurrence_versions : "regulation_version"
    registrations ||--o| registration_withdrawal_records : "desistência"
    registration_withdrawal_records ||--o{ registration_withdrawal_versions : "policy keep/exclude"
    registration_withdrawal_versions ||--o{ registration_withdrawal_game_links : "jogos afetados"
    game_occurrence_versions ||--o{ registration_withdrawal_game_links : "ocorrência gerada"
    disputes ||--o{ public_standings_versions : "escopo público confirmado"
    public_standings_versions ||--o| public_standings_heads : "vigente"
```

## B5. Conquistas e perfis

```mermaid
erDiagram
    disputes ||--o{ achievement_draft_versions : "rascunhos"
    achievement_draft_versions ||--o| achievement_draft_heads : "vigente"
    achievement_draft_versions ||--o{ achievement_draft_registrations : "colocações"
    achievement_draft_versions ||--o{ achievement_draft_people : "honrarias (pessoa + vínculo)"
    achievement_draft_versions ||--o{ achievement_publication_versions : "draft_version confirmada"
    achievement_publication_versions ||--o| published_achievements : "público"
    athletes ||--o{ player_profile_versions : "perfil confirmado"
    player_profile_versions ||--o| published_player_profiles : "cartão público"
```

## B6. Subsistema `es_*` (isolado)

```mermaid
erDiagram
    auth_users ||--o| es_catalog : "owner_id"
    auth_users ||--o{ es_teams : "owner_id"
    es_teams ||--o{ es_players : "(team_id, owner_id)"
    es_teams ||--o{ es_staff : "(team_id, owner_id)"
    auth_users ||--o{ es_matches : "owner_id"
    es_matches ||--o{ es_match_teams : "(match_id, owner_id)"
    es_matches ||--o{ es_participants : "(match_id, owner_id)"
    es_matches ||--o{ es_periods : "(match_id, owner_id)"
    es_matches ||--o{ es_events : "(match_id, owner_id), seq"
    es_matches ||--o{ es_event_revisions : "(match_id, owner_id)"
    auth_users ||--o{ es_sync_receipts : "owner_id"
```

Não existe FK entre `es_*` e `games`/`registrations`/`persons`. A única ponte encontrada é de leitura: a migration `copa_es_catalog` copiou, uma vez, categorias e nomes de equipes de um campeonato (id `72b53379-…`) para `es_catalog` do administrador.
