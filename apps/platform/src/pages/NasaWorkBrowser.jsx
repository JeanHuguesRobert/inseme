import { useEffect, useState } from "react";
import { useSearchParams, useNavigate, Link } from "react-router-dom";
import { isNasaPacketRef, nasaWorkLocation } from "../lib/jhnNavigation.js";
import { readNasaWorkObservation, submitNasaJudgment } from "./nasaWorkObservation.js";
import DataTablesCore from "datatables.net-dt";
import CorpusDataTable from "../components/CorpusDataTable.jsx";

const terminal = new Set(["completed", "failed", "cancelled", "blocked", "unassessed"]);
// These are display choices only; notebook membership comes from Cogentia Core.
const notebooks = [
  ["orders", "Carnet de Commandes"],
  ["work", "Carnet de Travail"],
  ["results", "Carnet de Résultats"],
  ["judgment", "Carnet de Judgment"],
];
const notebookIds = new Set(notebooks.map(([id]) => id));

const labels = {
  completed: "Completed",
  failed: "Failed",
  cancelled: "Cancelled",
  created: "Created",
  in_progress: "In progress",
  input_required: "Awaiting input",
  reconciliation_required: "Needs reconciliation",
  cancel_requested: "Cancellation requested",
  blocked: "Blocked — work not completed",
  unassessed: "Transport closed — work not assessed",
  unknown: "Unknown",
  awaiting_judgment: "Judgment demandé",
};
const val = (x) => x ?? "—";
const safeIssue = (x) =>
  typeof x === "string" && /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/issues\/[1-9][0-9]*$/.test(x);
const state = (x) => labels[x] || "Unknown";
const wakeDate = new Intl.DateTimeFormat("fr-FR", {
  dateStyle: "short",
  timeStyle: "short",
});
const tableText = DataTablesCore.render.text();
const workColumns = [
  { title: "Travail", data: "title" },
  { title: "État", data: "status", render: tableText },
  {
    title: "Réveillé le",
    data: "wakeTime",
    type: "num",
    render: (time, type) => {
      if (type === "sort" || type === "type") return time ?? 0;
      return time === null ? "—" : wakeDate.format(time);
    },
  },
  { title: "Responsable", data: "responsible", render: tableText },
];
const workSlots = {
  0: (title, type, row) =>
    type === "display" && isNasaPacketRef(row.packetRef) ? (
      <Link className="text-emerald-300 underline" to={nasaWorkLocation(row.packetRef)}>
        {title}
      </Link>
    ) : type === "display" ? (
      <span>{title}</span>
    ) : (
      title
    ),
};

function Budget({ budget: b }) {
  return (
    <div className="mt-2 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
      {[
        ["Allocated", b?.allocated_steps],
        ["Consumed", b?.consumed_steps],
        ["Reserved", b?.reserved_steps],
        ["Returned", b?.returned_steps],
      ].map(([label, v]) => (
        <div key={label}>
          <span className="block text-xs text-slate-400">{label}</span>
          {val(v)} Steps
        </div>
      ))}
      <p className="col-span-full text-xs text-slate-400">Accounting: {val(b?.status)}</p>
    </div>
  );
}
function WorkResult({ detail: d }) {
  return (
    <section aria-label="Work result" className="space-y-3 rounded-lg border border-slate-700 p-4">
      <h4 className="font-semibold">Result and delivery</h4>
      {d?.completion_criteria && (
        <div>
          <h5 className="text-xs font-medium text-slate-400">Expected result</h5>
          <p className="mt-1 whitespace-pre-wrap text-sm">{d.completion_criteria}</p>
        </div>
      )}
      {d?.judgment ? (
        <div>
          <h5 className="text-xs font-medium text-slate-400">
            Responsible agent's recorded judgment
          </h5>
          <p className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-100">
            {d.judgment.summary}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            {val(d.judgment.author_ref)} · {state(d.judgment.status)} · COP event{" "}
            {val(d.judgment.event_ref?.seq)}
          </p>
        </div>
      ) : (
        <p className="text-sm text-slate-400">No verified finish judgment available.</p>
      )}
      {d?.receipts?.length > 0 && (
        <div>
          <h5 className="text-xs font-medium text-slate-400">Recorded execution receipts</h5>
          <ul className="mt-2 space-y-2 text-xs">
            {d.receipts.map((r) => (
              <li key={r.event_ref?.id || r.trace_ref}>
                <p>
                  {r.capability} · {r.status} · COP event {val(r.event_ref?.seq)}
                </p>
                <code className="block break-all text-slate-400">{r.trace_ref}</code>
                <code className="block break-all text-slate-400">{r.receipt_hash}</code>
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="text-xs text-slate-400">
        {d?.deliverable_manifest_status === "not_recorded"
          ? "No structured deliverable manifest recorded. See the source work and judgment for context."
          : "Delivery manifest unavailable."}
      </p>
    </section>
  );
}
function Detail({ item: x }) {
  return (
    <div className="mt-4 space-y-3 border-t border-slate-700 pt-4">
      <dl className="grid gap-2 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-slate-400">Responsible agent</dt>
          <dd>{val(x.responsible_agent_ref)}</dd>
        </div>
        <div>
          <dt className="text-slate-400">Commissioned by</dt>
          <dd>{val(x.commissioned_by_agent_ref || x.commissioned_by_principal_ref)}</dd>
        </div>
        <div>
          <dt className="text-slate-400">Assignment revision</dt>
          <dd>{val(x.assignment_revision)}</dd>
        </div>
        <div>
          <dt className="text-slate-400">Transport phase</dt>
          <dd>{val(x.phase)}</dd>
        </div>
        <div>
          <dt className="text-slate-400">Result assessment</dt>
          <dd>{val(x.result?.postcondition_status)}</dd>
        </div>
      </dl>
      <Budget budget={x.budget} />
      <p className="break-all text-xs text-slate-400">{x.packet_ref}</p>
      {safeIssue(x.source_ref) && (
        <a
          className="text-sm text-emerald-400 underline"
          href={x.source_ref}
          target="_blank"
          rel="noreferrer"
        >
          Source work / GitHub Issue
        </a>
      )}
      <WorkResult detail={x.result_detail} />
      <h4 className="font-medium">Evidence</h4>
      <ul className="space-y-2 text-sm">
        {["packet", "budget", "parent_budget"].map((k) => (
          <li key={k}>
            {k}: {val(x.proofs?.[k]?.status)} · {val(x.proofs?.[k]?.events)} events
            {x.proofs?.[k]?.head && (
              <code className="block break-all text-xs text-slate-400">{x.proofs[k].head}</code>
            )}
          </li>
        ))}
      </ul>
      {x.proofs?.parent_settlement && (
        <p className="break-all text-xs text-slate-400">
          Parent settlement: event {x.proofs.parent_settlement.seq} ·{" "}
          {x.proofs.parent_settlement.id}
        </p>
      )}
      <h4 className="font-medium">Recent packet events</h4>
      <ol className="space-y-1 text-sm text-slate-300">
        {(x.timeline || []).map((e) => (
          <li key={e.seq}>
            {e.seq} · {val(e.phase)}
          </li>
        ))}
      </ol>
    </div>
  );
}
export default function NasaWorkBrowser({ token }) {
  const [view, setView] = useState(null),
    [error, setError] = useState(null),
    [filter, setFilter] = useState("all");
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const requested = params.get("work");
  const selected = isNasaPacketRef(requested) ? requested : null;
  const setSelected = (ref) => {
    const next = new URLSearchParams(params);
    if (ref) next.set("work", ref);
    else next.delete("work");
    navigate({ search: next.toString(), hash: "#commissioned-work" });
  };
  const notebook = notebookIds.has(filter) ? filter : null;
  const [detail, setDetail] = useState(null),
    [detailError, setDetailError] = useState(null);
  const [revision, setRevision] = useState(0);
  const [question, setQuestion] = useState(null);
  const [decision, setDecision] = useState("");
  const [reason, setReason] = useState("");
  const [answerError, setAnswerError] = useState(null);
  const [answerReceipt, setAnswerReceipt] = useState(null);
  const [answerBusy, setAnswerBusy] = useState(false);
  const chooseQuestion = (item) => {
    setQuestion(item);
    setDecision("");
    setReason("");
    setAnswerError(null);
    setAnswerReceipt(null);
  };
  const submitAnswer = async (event) => {
    event.preventDefault();
    if (!question || answerBusy || !decision.trim() || !reason.trim()) return;
    setAnswerBusy(true);
    setAnswerError(null);
    try {
      const receipt = await submitNasaJudgment({
        token,
        continuation_id: question.continuation_id,
        revision: question.revision,
        decision,
        reason,
      });
      setAnswerReceipt(receipt);
      setQuestion(null);
      setRevision((r) => r + 1);
    } catch (error) {
      setAnswerError(error.message);
    } finally {
      setAnswerBusy(false);
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    let live = true;
    setView(null);
    setError(null);
    readNasaWorkObservation({ token, notebook, signal: controller.signal })
      .then((v) => {
        if (live) setView(v);
      })
      .catch((e) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
      controller.abort();
    };
  }, [token, notebook, revision]);
  useEffect(() => {
    setDetail(null);
    setDetailError(null);
    if (!selected) return;
    const controller = new AbortController();
    let live = true;
    readNasaWorkObservation({ token, packetRef: selected, signal: controller.signal })
      .then((v) => {
        if (live) {
          setDetail(v.items[0] || null);
          if (!v.items.length) setDetailError("Work detail unavailable");
        }
      })
      .catch((e) => {
        if (live) setDetailError(e.message);
      });
    return () => {
      live = false;
      controller.abort();
    };
  }, [token, selected, revision]);
  const woken = view?.recent_timed_wakes || [];
  const needsInput = woken.filter((x) => x.timed_wake?.awaiting_input);
  const rows = notebook
    ? view?.notebook === notebook
      ? view.items
      : []
    : filter === "woken"
      ? woken
      : filter === "needs-input"
        ? needsInput
        : (view?.items || []).filter(
            (x) =>
              filter === "all" ||
              (filter === "closed"
                ? terminal.has(x.work_status)
                : !terminal.has(x.work_status) && x.work_status !== "unknown")
          );
  return (
    <section
      id="commissioned-work"
      className="mt-8 scroll-mt-32 space-y-4"
      aria-label="Commissioned work"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-2xl font-semibold">Commissioned work</h2>
        <button
          onClick={() => setRevision((r) => r + 1)}
          className="rounded border border-slate-600 px-3 py-2 text-sm"
        >
          Refresh work
        </button>
      </div>
      <p className="text-sm text-slate-400">
        COP packet-local observations, not GitHub issues or continuation counts.
      </p>
      <div className="flex flex-wrap gap-2" aria-label="Carnets du Poste de Pilotage">
        {[...notebooks, ["all", "Tous les travaux"]].map(([id, label]) => (
          <button
            key={id}
            aria-pressed={filter === id}
            className={
              "rounded border border-slate-600 px-3 py-2 text-sm " +
              (filter === id ? "bg-slate-700" : "")
            }
            onClick={() => {
              setFilter(id);
              setSelected(null);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {notebook && (
        <p className="text-sm text-slate-400">
          {notebook === "judgment"
            ? "Projection du Core · demandes de Judgment explicitement adressées, CPS local."
            : "Projection du Core · travaux commissionnés dans COP, couverture CPS partielle."}
        </p>
      )}
      {error && (
        <p className="text-amber-200" role="alert">
          Work source unavailable: {error}
        </p>
      )}
      {!view && !error && <p className="text-slate-400">Reading COP journals…</p>}
      {view && (
        <>
          <p className="text-xs text-slate-400">
            Observed {val(view.generated_at)} ·{" "}
            {notebook === "judgment"
              ? `Continuations: ${val(view.sources?.continuations)}`
              : `Work: ${val(view.sources?.work)} · Root budget: ${val(view.sources?.root)}`}
          </p>
          {notebook === "judgment" && view.sources?.continuations !== "available" && (
            <p className="text-amber-200">Source CPS indisponible ; total inconnu.</p>
          )}
          {notebook === "judgment" && view.sources?.continuations === "available" && (
            <p className="text-xs text-slate-400">
              {val(view.coverage?.unaddressed_live_continuations)} continuations vivantes sans
              adresse explicite ; elles ne constituent pas des Judgments qui vous sont demandés.
            </p>
          )}
          {notebook !== "judgment" && view.sources?.work !== "available" && (
            <p className="text-amber-200">Work source unavailable; total unknown.</p>
          )}
          {notebook !== "judgment" && view.sources?.root !== "available" && (
            <p className="text-amber-200">
              Root accounting unavailable; local results remain visible.
            </p>
          )}
          {!notebook && (
            <div className="flex flex-wrap gap-2" aria-label="Filter work">
              {[
                ["all", "All"],
                ["open", "Open transports"],
                ["closed", "Closed transports"],
                ["woken", "Réveillés"],
                ["needs-input", `En attente de réponse (${needsInput.length})`],
              ].map(([k, label]) => (
                <button
                  key={k}
                  aria-pressed={filter === k}
                  className={
                    "rounded border border-slate-600 px-3 py-1 text-sm " +
                    (filter === k ? "bg-slate-700" : "")
                  }
                  onClick={() => {
                    setFilter(k);
                    setSelected(null);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
          {notebook && view.coverage?.unverified_assignment_count > 0 && (
            <p className="text-amber-200 text-sm">
              {view.coverage.unverified_assignment_count} affectations non vérifiées dans cette
              source.
            </p>
          )}
          <p className="text-sm text-slate-400">
            {rows.length} displayed
            {filter !== "woken" &&
              filter !== "needs-input" &&
              ` · ${val(view.total)} observed in locality`}
            {filter === "woken" || filter === "needs-input"
              ? " · sur les 30 derniers réveils"
              : view.total > view.items.length
                ? " · échantillon limité"
                : ""}
          </p>
          {notebook &&
            view.notebook === notebook &&
            (notebook === "judgment"
              ? view.sources?.continuations === "available"
              : view.sources?.work === "available") &&
            rows.length === 0 && (
              <p className="text-slate-400 text-sm">
                {notebook === "judgment"
                  ? "Aucun Judgment explicitement adressé à votre identité dans cette source."
                  : "Aucun travail correspondant dans cette source."}
              </p>
            )}
          {notebook === "judgment" && rows.length > 0 && (
            <CorpusDataTable
              key="judgment"
              caption="Demandes de Judgment"
              columns={[
                { title: "Question", data: "question" },
                { title: "Demandé par", data: "requester" },
                { title: "Continuation", data: "ref" },
                { title: "Réponse", data: "ref" },
              ]}
              slots={{
                3: (_ref, type, row) =>
                  type === "display" ? (
                    row.answerable ? (
                      <button
                        className="text-emerald-300 underline"
                        onClick={() => chooseQuestion(row.item)}
                      >
                        Répondre
                      </button>
                    ) : (
                      <span>Retour spécifique</span>
                    )
                  ) : (
                    ""
                  ),
              }}
              data={rows.map((x) => ({
                question: x.judgment?.question,
                requester: x.judgment?.requested_by_ref,
                ref: x.continuation_id,
                answerable: x.judgment?.answerable === true,
                item: x,
              }))}
            />
          )}
          {notebook === "judgment" && answerReceipt && (
            <article role="status" className="rounded border border-slate-700 p-3 space-y-2">
              <p>Réponse enregistrée dans la continuation d'origine.</p>
              <p>
                {answerReceipt.reentry?.resumed === true
                  ? "Calcul repris et reçu vérifié."
                  : "Résultat disponible ; reprise non confirmée."}
              </p>
              <p className="break-all text-xs text-slate-400">
                {answerReceipt.reentry?.receipt_ref || answerReceipt.result_ref}
              </p>
            </article>
          )}
          {notebook === "judgment" && question && (
            <form onSubmit={submitAnswer} className="rounded border border-slate-700 p-4 space-y-3">
              <h3 className="font-medium">{question.judgment?.question}</h3>
              <label className="block">
                Votre réponse
                {question.judgment?.allowed_decisions?.length ? (
                  <select
                    required
                    value={decision}
                    onChange={(e) => setDecision(e.target.value)}
                    className="block w-full bg-slate-900 rounded p-2"
                  >
                    <option value="">Choisir une réponse</option>
                    {question.judgment.allowed_decisions.map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    required
                    value={decision}
                    maxLength={400}
                    onChange={(e) => setDecision(e.target.value)}
                    className="block w-full bg-slate-900 rounded p-2"
                  />
                )}
              </label>
              <label className="block">
                Motif
                <textarea
                  required
                  value={reason}
                  maxLength={800}
                  onChange={(e) => setReason(e.target.value)}
                  className="block w-full bg-slate-900 rounded p-2"
                />
              </label>
              {answerError && (
                <p role="alert" className="text-amber-200">
                  {answerError}
                </p>
              )}
              <button
                type="submit"
                disabled={answerBusy || !decision.trim() || !reason.trim()}
                className="rounded border px-3 py-2 disabled:opacity-50"
              >
                Transmettre le Judgment
              </button>
              <button
                type="button"
                disabled={answerBusy}
                onClick={() => setQuestion(null)}
                className="ml-3 text-slate-300"
              >
                Annuler
              </button>
            </form>
          )}
          {notebook !== "judgment" && rows.length > 0 && (
            <CorpusDataTable
              key={filter}
              caption="Travaux commissionnés"
              columns={workColumns}
              slots={workSlots}
              order={filter === "woken" || filter === "needs-input" ? [[2, "desc"]] : []}
              data={rows.map((x) => {
                const time = Date.parse(x.timed_wake?.at ?? "");
                return {
                  title: x.purpose || x.packet_ref,
                  packetRef: x.packet_ref,
                  status: x.timed_wake?.awaiting_input
                    ? "En attente de réponse"
                    : state(x.work_status),
                  wakeTime: Number.isFinite(time) ? time : null,
                  responsible: val(x.responsible_agent_ref),
                };
              })}
            />
          )}
          {selected && (
            <article className="rounded-xl border border-slate-700 bg-slate-900/60 p-4">
              <div className="flex justify-between gap-2">
                <h3 className="font-medium">Travail sélectionné</h3>
                <button onClick={() => setSelected(null)} className="text-emerald-300 underline">
                  Retour à la liste
                </button>
              </div>
              {detail?.packet_ref === selected ? (
                <>
                  <p className="mt-2">{detail.purpose || detail.packet_ref}</p>
                  <Detail item={detail} />
                </>
              ) : (
                <p className="mt-2 text-sm text-slate-400">{detailError || "Reading detail…"}</p>
              )}
            </article>
          )}
          {(filter === "woken" || filter === "needs-input") && !rows.length && (
            <p className="text-sm text-slate-400">
              {view.recent_timed_wakes
                ? "Aucun réveil correspondant dans les travaux observés."
                : "Les traces de réveil ne sont pas disponibles sur cette source."}
            </p>
          )}
        </>
      )}
    </section>
  );
}
