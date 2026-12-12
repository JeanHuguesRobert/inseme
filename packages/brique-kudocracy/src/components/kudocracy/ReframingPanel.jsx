import React, { useState } from "react";
import { createReframingDraft } from "../../lib/reframing.js";

export default function ReframingPanel({ proposition }) {
  const [reason, setReason] = useState("other");
  const [draft, setDraft] = useState(null);
  const [message, setMessage] = useState("");

  const sourceChanged =
    draft &&
    (draft.source.proposition_id !== proposition.id ||
      draft.source.title !== proposition.title ||
      draft.source.description !== proposition.description ||
      draft.source.observed_updated_at !== (proposition.updated_at ?? null));

  function prepare() {
    try {
      setDraft(createReframingDraft(proposition, reason));
      setMessage("");
    } catch {
      setDraft(null);
      setMessage("Impossible de préparer le brouillon : la source est incomplète.");
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(draft.prompt);
      setMessage("Brouillon copié. Aucun envoi ni vote effectué.");
    } catch {
      setMessage("Copie indisponible : sélectionnez le texte manuellement.");
    }
  }

  return (
    <details className="mt-4">
      <summary className="cursor-pointer font-semibold">
        Faux dilemme — explorer d'autres formulations
      </summary>
      <p className="text-sm mt-2">
        Préparez un brouillon local pour examiner les termes du choix. Cette exploration ne
        constitue pas un vote et ne modifie pas la proposition.
      </p>
      <label className="block text-sm mt-2">
        Motif à explorer
        <select
          className="block border rounded p-2 mt-1"
          value={reason}
          onChange={(event) => {
            setReason(event.target.value);
            setDraft(null);
            setMessage("");
          }}
        >
          <option value="other">Autre / exploration libre</option>
          <option value="biased">Cadrage biaisé</option>
          <option value="incomplete">Proposition incomplète</option>
          <option value="ambiguous">Proposition ambiguë</option>
        </select>
      </label>
      <button type="button" className="border rounded p-2 mt-2" onClick={prepare}>
        Préparer le brouillon
      </button>
      {draft && (
        <div className="mt-2">
          <p className="text-sm">
            Instantané de travail, non certifié. Aucun transfert automatique vers une IA.
          </p>
          {sourceChanged && (
            <p className="text-sm font-semibold">
              La proposition affichée a changé depuis cet instantané. Le brouillon conserve le texte
              initial ; préparez-en un nouveau pour explorer la version affichée.
            </p>
          )}
          <textarea
            aria-label="Brouillon d'exploration"
            className="w-full border rounded p-2 mt-2 text-sm"
            rows={8}
            readOnly
            value={draft.prompt}
          />
          <button type="button" className="border rounded p-2" onClick={copy}>
            Copier le brouillon
          </button>
        </div>
      )}
      <p role="status" className="text-sm mt-2">
        {message}
      </p>
    </details>
  );
}
