/**
 * Shared RCH clinic pages, mounted under each staff role's RCH path:
 *  - /doctor/rch, /coordinator/rch
 *                    every patient registered in the ANC clinic with a
 *                    Register patient button;
 *  - .../clinic/:id  one request's clinic page: minimized record details link,
 *                    the RCH4 record editor and the accept/complete/card actions;
 *  - .../clinic/:id/mchdetail  the full Record details for one record;
 *  - .../clinic/:id/:section   one RCH4 section form (initial, pregnancy,
 *                    exam, labs, medi, visits, plan, danger); personal
 *                    information is edited from the mchdetail mother card,
 *                    and obstetric history lives in the initial record.
 *
 * /rch itself only routes the signed-in user to their role's RCH home.
 * Staff only; patients are sent to their own MCH Clinic screens.
 */
import { useCallback, useEffect, useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ArrowLeft, ChevronRight, Search, UserPlus } from "lucide-react";
import { apiGet } from "../api/client";
import { fetchRchCard } from "../api/reports";
import { getCoordinatorDoctors } from "../api/coordinator";
import { Card, EmptyState, ErrorState, Skeleton } from "../components/ui";
import { useSession } from "../state/app-context";
import { useRealtimeSync } from "../realtime/socket";
import { RchRecordDetails, RchRequestCard, type StaffRole } from "./rch-staff";
import {
  RCH_RECORD_SECTIONS,
  RchAncVisitRecord,
  RchClinicalRecordForm,
  RchInitialAntenatalForm,
  RchMotherInformationCard,
  RchRecordEditor,
  rchPatientName,
  rchSectionLabel,
  rchStatusLabel,
  rchStatusMeta,
  rchVisitLabel,
} from "./rch-shared";

function staffRoleOf(role: string | undefined): StaffRole {
  if (role === "admin") return "admin";
  if (role === "coordinator") return "coordinator";
  return "doctor";
}

/* -------------------------------- /rch entry ------------------------------ */

/** /rch → the signed-in user's RCH home. */
export function RchEntryRedirect() {
  const { user } = useSession();
  // RequireSession already sends guests to /login.
  if (!user) return null;
  if (user.role === "patient") return <Navigate to="/mch-clinic" replace />;
  if (user.role === "coordinator") return <Navigate to="/coordinator/rch" replace />;
  if (user.role === "admin") return <Navigate to="/admin/rch" replace />;
  if (user.role === "doctor") return <Navigate to="/doctor/rch" replace />;
  return <Navigate to="/dashboard" replace />;
}

/* ---------------------------- RCH clinic list ----------------------------- */

export function RchClinicListScreen({
  basePath,
  directRecord,
}: {
  basePath: string;
  /** Link to `basePath/:id` instead of `basePath/clinic/:id`. */
  directRecord?: boolean;
}) {
  const { t } = useTranslation();
  const { user } = useSession();
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");

  const load = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      setError("");
      try {
        const res = await apiGet<any[]>("/rch/");
        setItems(res.data ?? []);
      } catch (e: any) {
        setError(e?.message || t("rch.unableToLoadRecords"));
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [t]
  );

  useEffect(() => {
    // Staff clinic: patients use /mch-clinic, so don't fetch for them.
    if (user?.role === "patient") return;
    void load();
  }, [load, user?.role]);

  useRealtimeSync({
    refresh: () => {
      void load(true);
    },
    events: ["platform.data.updated"],
    resources: ["rch"],
  });

  if (user?.role === "patient") return <Navigate to="/mch-clinic" replace />;
  if (loading) {
    return (
      <div className="page admin-form-page">
        <Skeleton lines={6} />
      </div>
    );
  }
  if (error) {
    return (
      <div className="page admin-form-page">
        <ErrorState message={error} onRetry={() => void load()} />
      </div>
    );
  }

  const query = search.trim().toLowerCase();
  const filtered = query
    ? items.filter((r) =>
        [
          String(r.id),
          rchPatientName(r),
          String(r.record?.anc_number ?? ""),
          String(r.preferred_clinic ?? ""),
          String(r.patient?.phone ?? ""),
          String(r.phone ?? ""),
        ]
          .join(" ")
          .toLowerCase()
          .includes(query)
      )
    : items;

  return (
    <div className="page admin-form-page">
      <div className="doctor-page-header">
        <div>
          <p className="doctor-eyebrow">{t("rch.eyebrow")}</p>
          <h1>{t("rch.clinicTitle")}</h1>
          <p>{t("rch.clinicDesc")}</p>
        </div>
        <div className="doctor-header-actions">
          <Link to="/rch/new" className="doctor-primary-button">
            <UserPlus size={16} /> {t("rch.registerPatient")}
          </Link>
        </div>
      </div>

      <Card className="admin-table-card rch-toolbar-card">
        <div className="admin-table-toolbar rch-toolbar">
          <div className="admin-search">
            <Search size={16} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("rch.searchPlaceholder")}
              aria-label={t("rch.searchPlaceholder")}
            />
          </div>
          <span className="rch-hint">{t("rch.clinicCount", { count: filtered.length })}</span>
        </div>
      </Card>

      {filtered.length === 0 ? (
        <Card className="admin-table-card">
          <EmptyState
            title={items.length === 0 ? t("rch.emptyTitle") : t("rch.noResultsTitle")}
            description={items.length === 0 ? t("rch.emptyDesc") : t("rch.noResultsDesc")}
          />
        </Card>
      ) : (
        <div className="rch-clinic-list">
          {filtered.map((r) => {
            const meta = rchStatusMeta(r.status);
            return (
              <Link key={r.id} to={recordBaseOf(basePath, r.id, directRecord)} className="rch-clinic-row">
                <div className="rch-clinic-row__main">
                  <strong>{rchPatientName(r)}</strong>
                  <small>
                    {t("rch.caseNumber", { id: r.id })} · {t("rch.fields.anc_number")}:{" "}
                    {r.record?.anc_number || t("rch.notRecorded")}
                    {r.preferred_clinic ? ` · ${r.preferred_clinic}` : ""}
                  </small>
                </div>
                <span className={`psych-case-status psych-case-status--${meta.tone}`}>
                  {rchStatusLabel(r.status, t)}
                </span>
                <ChevronRight size={16} />
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ------------------------------ clinic/:id -------------------------------- */

/**
 * The record's base path: `.../clinic/:id` for doctors and coordinators, or
 * `.../:id` directly under the RCH home for admin (`/admin/rch/:id`).
 */
function recordBaseOf(basePath: string, id: number, directRecord?: boolean): string {
  return directRecord ? `${basePath}/${id}` : `${basePath}/clinic/${id}`;
}

export function RchClinicDetailScreen({
  basePath,
  directRecord,
}: {
  basePath: string;
  /** Link to `basePath/:id` instead of `basePath/clinic/:id`. */
  directRecord?: boolean;
}) {
  const { t } = useTranslation();
  const params = useParams();
  const navigate = useNavigate();
  const { user } = useSession();
  const requestId = Number(params.id);

  const [request, setRequest] = useState<any>(null);
  const [doctors, setDoctors] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const role = staffRoleOf(user?.role);

  const load = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      setError("");
      try {
        const res = await apiGet<any>("/rch/", { id: String(requestId) });
        setRequest(res.data);
        if (user?.role === "coordinator") {
          try {
            const roster = await getCoordinatorDoctors(new Date().toISOString().slice(0, 10));
            setDoctors(roster.data ?? []);
          } catch {
            setDoctors([]);
          }
        }
      } catch (e: any) {
        // A just-deleted request sends the user back to the clinic list.
        if (e?.status === 404) navigate(basePath, { replace: true });
        else setError(e?.message || t("rch.recordLoadError"));
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [requestId, navigate, basePath, t, user?.role]
  );

  useEffect(() => {
    void load();
  }, [load]);

  if (user?.role === "patient") return <Navigate to="/mch-clinic" replace />;
  if (!Number.isInteger(requestId) || requestId <= 0) return <Navigate to="/rch" replace />;
  if (loading) {
    return (
      <div className="page admin-form-page">
        <Skeleton lines={6} />
      </div>
    );
  }
  if (error || !request) {
    return (
      <div className="page admin-form-page">
        <ErrorState message={error || t("rch.recordLoadError")} onRetry={() => void load()} />
      </div>
    );
  }

  return (
    <div className="page admin-form-page">
      <div className="doctor-page-header">
        <div>
          <p className="doctor-eyebrow">{t("rch.eyebrow")}</p>
          <h1>{t("rch.caseNumber", { id: request.id })}</h1>
          <p>{t("rch.clinicDetailDesc")}</p>
        </div>
        <div className="doctor-header-actions">
          <Link to={basePath} className="page-back">
            <ArrowLeft size={16} /> {t("rch.backToClinic")}
          </Link>
        </div>
      </div>

      <RchRequestCard
        r={request}
        role={role}
        doctors={doctors.filter((doctor: any) => doctor.is_available)}
        onChanged={() => void load(true)}
        detailsHref={`${recordBaseOf(basePath, request.id, directRecord)}/mchdetail`}
        sectionsBase={recordBaseOf(basePath, request.id, directRecord)}
      />
    </div>
  );
}

/* ------------------------- clinic/:id/mchdetail --------------------------- */

export function RchClinicRecordDetailsScreen({
  basePath,
  directRecord,
}: {
  basePath: string;
  /** Link to `basePath/:id` instead of `basePath/clinic/:id`. */
  directRecord?: boolean;
}) {
  const { t } = useTranslation();
  const params = useParams();
  const navigate = useNavigate();
  const { user } = useSession();
  const requestId = Number(params.id);

  const [request, setRequest] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);

  const load = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      setError("");
      try {
        const res = await apiGet<any>("/rch/", { id: String(requestId) });
        setRequest(res.data);
      } catch (e: any) {
        // A just-deleted record sends the user back to the clinic list.
        if (e?.status === 404) navigate(basePath, { replace: true });
        else setError(e?.message || t("rch.recordLoadError"));
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [requestId, navigate, basePath, t]
  );

  useEffect(() => {
    void load();
  }, [load]);

  if (user?.role === "patient") return <Navigate to="/mch-clinic" replace />;
  if (!Number.isInteger(requestId) || requestId <= 0) return <Navigate to="/rch" replace />;
  if (loading) {
    return (
      <div className="page admin-form-page">
        <Skeleton lines={6} />
      </div>
    );
  }
  if (error || !request) {
    return (
      <div className="page admin-form-page">
        <ErrorState message={error || t("rch.recordLoadError")} onRetry={() => void load()} />
      </div>
    );
  }

  return (
    <div className="page admin-form-page">
      <div className="doctor-page-header">
        <div>
          <p className="doctor-eyebrow">{t("rch.caseNumber", { id: request.id })}</p>
          <h1>{t("rch.requestDetails")}</h1>
          <p>{rchPatientName(request)}</p>
        </div>
        <div className="doctor-header-actions">
          <Link to={recordBaseOf(basePath, request.id, directRecord)} className="page-back">
            <ArrowLeft size={16} /> {t("rch.backToRecord")}
          </Link>
        </div>
      </div>

      <RchRecordDetails r={request} />

      <Card className="admin-table-card">
        <RchMotherInformationCard
          request={request}
          editing={editing}
          onToggleEdit={() => setEditing((value) => !value)}
          onChanged={() => {
            setEditing(false);
            void load(true);
          }}
        />
      </Card>
    </div>
  );
}

/* ----------------------- clinic/:id/:section form -------------------------- */

export function RchClinicSectionScreen({
  basePath,
  directRecord,
}: {
  basePath: string;
  /** Link to `basePath/:id` instead of `basePath/clinic/:id`. */
  directRecord?: boolean;
}) {
  const { t } = useTranslation();
  const params = useParams();
  const navigate = useNavigate();
  const { user } = useSession();
  const requestId = Number(params.id);
  const sectionDef = RCH_RECORD_SECTIONS.find((item) => item.slug === params.section);

  const [request, setRequest] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(
    async (silent = false) => {
      if (!sectionDef) return;
      if (!silent) setLoading(true);
      setError("");
      try {
        const res = await apiGet<any>("/rch/", { id: String(requestId) });
        setRequest(res.data);
      } catch (e: any) {
        // A just-deleted record sends the user back to the clinic list.
        if (e?.status === 404) navigate(basePath, { replace: true });
        else setError(e?.message || t("rch.recordLoadError"));
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [requestId, navigate, basePath, t, sectionDef]
  );

  useEffect(() => {
    void load();
  }, [load]);

  if (user?.role === "patient") return <Navigate to="/mch-clinic" replace />;
  if (!Number.isInteger(requestId) || requestId <= 0) return <Navigate to="/rch" replace />;
  if (!sectionDef) {
    // The personal form now lives in the mother-information card on mchdetail
    // and the obstetric history lives in the initial antenatal record.
    const target =
      params.section === "personal"
        ? `${recordBaseOf(basePath, requestId, directRecord)}/mchdetail`
        : params.section === "history"
          ? `${recordBaseOf(basePath, requestId, directRecord)}/initial`
          : recordBaseOf(basePath, requestId, directRecord);
    return <Navigate to={target} replace />;
  }
  if (loading) {
    return (
      <div className="page admin-form-page">
        <Skeleton lines={6} />
      </div>
    );
  }
  if (error || !request) {
    return (
      <div className="page admin-form-page">
        <ErrorState message={error || t("rch.recordLoadError")} onRetry={() => void load()} />
      </div>
    );
  }

  return (
    <div className="page admin-form-page">
      <div className="doctor-page-header">
        <div>
          <p className="doctor-eyebrow">{t("rch.caseNumber", { id: request.id })}</p>
          <h1>{rchSectionLabel(sectionDef, t)}</h1>
          <p>{rchPatientName(request)}</p>
        </div>
        <div className="doctor-header-actions">
          <Link to={recordBaseOf(basePath, request.id, directRecord)} className="page-back">
            <ArrowLeft size={16} /> {t("rch.backToRecord")}
          </Link>
        </div>
      </div>

      <Card className="admin-table-card">
        {sectionDef.slug === "initial" ? (
          <RchInitialAntenatalForm request={request} onChanged={() => void load(true)} />
        ) : sectionDef.slug === "clinical" ? (
          <RchClinicalRecordForm request={request} onChanged={() => void load(true)} />
        ) : (
          <RchRecordEditor
            key={sectionDef.tab}
            request={request}
            onChanged={() => void load(true)}
            onlyTab={sectionDef.tab}
            blankForm
          />
        )}
      </Card>
    </div>
  );
}

/* ----------------------- clinic/:id/anc/:visitId record -------------------- */

/** One ANC visit record, reached from the ANC visit rows on the record page. */
export function RchClinicAncScreen({
  basePath,
  directRecord,
}: {
  basePath: string;
  /** Link to `basePath/:id` instead of `basePath/clinic/:id`. */
  directRecord?: boolean;
}) {
  const { t } = useTranslation();
  const params = useParams();
  const navigate = useNavigate();
  const { user } = useSession();
  const requestId = Number(params.id);
  const visitId = Number(params.visitId);

  const [request, setRequest] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      setError("");
      try {
        const res = await apiGet<any>("/rch/", { id: String(requestId) });
        setRequest(res.data);
      } catch (e: any) {
        // A just-deleted record sends the user back to the clinic list.
        if (e?.status === 404) navigate(basePath, { replace: true });
        else setError(e?.message || t("rch.recordLoadError"));
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [requestId, navigate, basePath, t]
  );

  useEffect(() => {
    void load();
  }, [load]);

  if (user?.role === "patient") return <Navigate to="/mch-clinic" replace />;
  if (!Number.isInteger(requestId) || requestId <= 0) return <Navigate to="/rch" replace />;
  if (loading) {
    return (
      <div className="page admin-form-page">
        <Skeleton lines={6} />
      </div>
    );
  }
  if (error || !request) {
    return (
      <div className="page admin-form-page">
        <ErrorState message={error || t("rch.recordLoadError")} onRetry={() => void load()} />
      </div>
    );
  }

  const visits: any[] = [...(request.record?.visits ?? [])].sort(
    (a: any, b: any) => a.visit_number - b.visit_number
  );
  const visit = visits.find((item: any) => item.id === visitId);
  if (!visit) return <Navigate to={recordBaseOf(basePath, request.id, directRecord)} replace />;

  return (
    <div className="page admin-form-page">
      <div className="doctor-page-header">
        <div>
          <p className="doctor-eyebrow">{t("rch.caseNumber", { id: request.id })}</p>
          <h1>{rchVisitLabel(visit.visit_number, t)}</h1>
          <p>{rchPatientName(request)}</p>
        </div>
        <div className="doctor-header-actions">
          <Link to={recordBaseOf(basePath, request.id, directRecord)} className="page-back">
            <ArrowLeft size={16} /> {t("rch.backToRecord")}
          </Link>
        </div>
      </div>

      <Card className="admin-table-card">
        <RchAncVisitRecord
          request={request}
          visit={visit}
          isInitial={visit.id === visits[0]?.id}
          onChanged={() => void load(true)}
        />
      </Card>
    </div>
  );
}


export function RchClinicCardScreen({ basePath, directRecord }: { basePath: string; directRecord?: boolean }) {
  const { t } = useTranslation();
  const params = useParams();
  const requestId = Number(params.id);
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let objectUrl: string | null = null;
    if (!Number.isInteger(requestId) || requestId <= 0) {
      setError(t("rch.recordLoadError"));
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    fetchRchCard(requestId)
      .then(({ blob }) => {
        objectUrl = URL.createObjectURL(blob);
        setUrl(`${objectUrl}#toolbar=0&navpanes=0&scrollbar=1`);
      })
      .catch((e: any) => setError(e?.message || t("rch.cardOpenError")))
      .finally(() => setLoading(false));
    return () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [requestId, t]);

  const detailPath = directRecord ? `${basePath}/${requestId}` : `${basePath}/clinic/${requestId}`;
  if (!Number.isInteger(requestId) || requestId <= 0) return <Navigate to={basePath} replace />;

  return (
    <div className="page admin-form-page">
      <div className="doctor-page-header">
        <div>
          <p className="doctor-eyebrow">{t("rch.eyebrow")}</p>
          <h1>{t("rch.viewCard")}</h1>
          <p>{t("rch.caseNumber", { id: requestId })}</p>
        </div>
        <div className="doctor-header-actions">
          <Link to={detailPath} className="page-back">
            <ArrowLeft size={16} /> {t("common.back", { defaultValue: "Back" })}
          </Link>
        </div>
      </div>
      {loading && <Skeleton lines={8} />}
      {error && <ErrorState message={error} onRetry={() => window.location.reload()} />}
      {url && (
        <Card className="admin-table-card">
          <iframe src={url} title={t("rch.viewCard")} style={{ width: "100%", minHeight: "80vh", border: "none", borderRadius: 8 }} />
        </Card>
      )}
    </div>
  );
}
