import { useRef } from "react";
import { AdminDialog } from "../competition/admin-dialog";
import type { PlayerProfileMetadata } from "../player-profile/contract";
import {
  profileCardLines,
  profileDraftAge,
} from "../player-profile/profile-card";

export function ProfileSaveReview({
  draft,
  publicationVersion,
  busy,
  onClose,
  onSave,
}: {
  draft: { metadata: PlayerProfileMetadata; date: string | null };
  publicationVersion: number | null;
  busy: boolean;
  onClose: () => void;
  onSave: (publish: boolean) => void;
}) {
  const onlySave = useRef<HTMLButtonElement>(null);
  const { metadata, date } = draft;
  const lines = profileCardLines(
    metadata,
    profileDraftAge(metadata.publicBirthYear, date),
  );
  return (
    <AdminDialog
      title="Publicar os dados do perfil?"
      open
      busy={busy}
      onClose={onClose}
      closeLabel="Voltar à edição"
      initialFocus={onlySave}
      footer={
        <>
          <button
            ref={onlySave}
            type="button"
            className="secondary"
            disabled={busy}
            onClick={() => onSave(false)}
          >
            Só salvar
          </button>
          <button
            type="button"
            disabled={busy || publicationVersion === null}
            onClick={() => onSave(true)}
          >
            Salvar e publicar
          </button>
        </>
      }
    >
      <p>
        <strong>{metadata.name}</strong>
        {metadata.nickname && ` · ${metadata.nickname}`}
      </p>
      {!!lines.length && (
        <ul className="profile-review-lines">
          {lines.map((line, index) => (
            <li key={index}>{line}</li>
          ))}
        </ul>
      )}
      {publicationVersion === null && (
        <p role="status">Publicação indisponível. Você pode só salvar.</p>
      )}
    </AdminDialog>
  );
}
