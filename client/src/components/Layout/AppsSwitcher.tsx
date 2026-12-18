import React, { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { authorizeSSO } from "../../services/authService";
import { appLinkProps, useLaunchLinks } from "../../pwa/ngaLaunch";
import { AppSwitcher } from "../appSwitcher/AppSwitcher";
import type { System } from "../../types/user.types";

const MIS_HOME = (import.meta.env.VITE_MIS_LOGIN_URL || "https://mis.amashuri.com/login").replace(/\/login\/?$/, "");

/** Task Mentor's app switcher: the shared card, fed with the person's systems and SSO links. */
const AppsSwitcher: React.FC<{ systems: System[] }> = ({ systems }) => {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const others = useMemo(() => systems.filter((s) => s.client_id !== import.meta.env.VITE_SSO_CLIENT_ID), [systems]);

  // Real links, so Chrome can open each app in its installed window (src/pwa/ngaLaunch.ts).
  const { tileProps } = useLaunchLinks(
    others,
    open,
    (clientId, redirectUri, state) => authorizeSSO(clientId, redirectUri, "code", state),
    (system, redirectUri, state) => {
      const loginUrl = new URL("/mis/login", window.location.origin);
      loginUrl.searchParams.set("client_id", system.client_id!);
      loginUrl.searchParams.set("redirect_uri", redirectUri);
      loginUrl.searchParams.set("response_type", "code");
      loginUrl.searchParams.set("state", state);
      return loginUrl.toString();
    },
  );
  const close = () => setOpen(false);

  return (
    <AppSwitcher
      current="taskmentor_app"
      open={open}
      onOpenChange={setOpen}
      onHome={() => navigate("/dashboard")}
      installLink={appLinkProps(`${MIS_HOME}/apps`)}
      apps={[
        // Amashuri is the hub: it isn't in its own list of systems.
        { id: "mis", name: "Amashuri", clientId: "mis", link: appLinkProps(MIS_HOME, close) },
        ...others.map((s) => ({
          id: String(s.system_id),
          name: s.name,
          description: s.description,
          iconUrl: s.icon_url,
          clientId: s.client_id,
          link: tileProps(s, close),
        })),
      ]}
    />
  );
};

export default AppsSwitcher;
