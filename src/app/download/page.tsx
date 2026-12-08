import type { Metadata } from "next";
import { DownloadClient } from "./DownloadClient";

export const metadata: Metadata = {
  title: "USDFirm 稳定币协议与储备公示端 · 客户端安装",
  description: "美元稳定币 USDF 底层铸造与销毁协议、多签财资池及实时储备金透明度看板。一键添加到主屏幕随时查验。",
  alternates: {
    canonical: "https://www.usdfirm.com/download",
  },
};

export default function DownloadPage() {
  return <DownloadClient />;
}
