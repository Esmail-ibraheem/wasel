import type { Metadata } from "next";
import { DisplayApp } from "./display-app";

export const metadata: Metadata = {
  title: "واصل شاشة",
  description: "شاشة عرض إشعارات المحافظ",
};

/**
 * The remote display ("واصل شاشة"). Standalone full-screen page for a Windows PC
 * in browser kiosk mode or an Android TV box (browser or the WebView wrapper app).
 * No login: the display pairs with a one-time code and keeps its device token in an httpOnly cookie.
 */
export default function DisplayPage() {
  return <DisplayApp />;
}
