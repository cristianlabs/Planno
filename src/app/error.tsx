"use client";

import { ErrorScreen, type ErrorProps } from "@/components/ui/ErrorScreen";

export default function RootError(props: ErrorProps) {
    return <ErrorScreen {...props} fullScreen />;
}
