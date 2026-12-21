import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Baby, CheckCircle2 } from "lucide-react";
import { Card, Button } from "../components/ui";

export function MchClinicSuccessScreen() {
  const { t } = useTranslation();
  return (
    <div className="page">
      <Card className="card--fit">
        <div className="booking-success">
          <div className="booking-success__icon">
            <CheckCircle2 size={48} />
          </div>
          <h1 className="page__title">{t("mch.successTitle")}</h1>
          <p className="page__subtitle">{t("mch.successDesc")}</p>
          <div className="booking-success__actions">
            <Link to="/mch-clinic">
              <Button>
                <Baby size={16} /> {t("mch.viewMine")}
              </Button>
            </Link>
            <Link to="/dashboard">
              <Button variant="secondary">{t("mch.home")}</Button>
            </Link>
          </div>
        </div>
      </Card>
    </div>
  );
}
