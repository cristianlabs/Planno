"use client";

import { ErrorScreen, type ErrorProps } from "@/components/ui/ErrorScreen";

export default function PublicPageError(props: ErrorProps) {
    return <ErrorScreen {...props} fullScreen showHome={false} />;
}
