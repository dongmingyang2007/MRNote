"use client";

import dynamic from "next/dynamic";

export const AgentsOnPage = dynamic(() => import("./AgentsOnPage").then((module) => module.AgentsOnPage), { ssr: false, loading: () => null });
