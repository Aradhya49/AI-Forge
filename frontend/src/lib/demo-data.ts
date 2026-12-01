/**
 * DEMO DATA ONLY.
 * Everything in this file is invented sample content used to preview the dashboard layout
 * before the backend exists. It is not produced by AI agents, ML models or experiments.
 * Replace the call sites (see src/hooks/use-dashboard-data.ts) with api.* calls during integration.
 */
import type { DashboardData } from "@/types";

export const DEMO_DATA_LABEL = "Sample data";

export function getDemoDashboardData(): DashboardData {
  return {
    projects: [
      {
        id: "demo-1",
        name: "Clinic Appointment Portal",
        description: "Online booking and reminders for a multi-branch clinic.",
        methodology: "agile_scrum",
        status: "active",
        ownerId: "demo-user",
        memberIds: [],
        currentPhase: "Sprint 2",
        createdAt: "2026-10-01T09:00:00Z",
        updatedAt: "2026-11-30T16:20:00Z",
      },
      {
        id: "demo-2",
        name: "Warehouse Inventory Tracker",
        description: "Stock tracking with barcode scanning.",
        methodology: "waterfall",
        status: "planning",
        ownerId: "demo-user",
        memberIds: [],
        currentPhase: "System design",
        createdAt: "2026-10-12T09:00:00Z",
        updatedAt: "2026-11-29T11:05:00Z",
      },
      {
        id: "demo-3",
        name: "Smart Meter Firmware",
        description: "Embedded firmware for a utility metering device.",
        methodology: "v_model",
        status: "active",
        ownerId: "demo-user",
        memberIds: [],
        currentPhase: "Unit verification",
        createdAt: "2026-09-20T09:00:00Z",
        updatedAt: "2026-11-27T08:40:00Z",
      },
      {
        id: "demo-4",
        name: "Campus Events App",
        description: "Mobile app for student events and RSVPs.",
        methodology: "iterative",
        status: "on_hold",
        ownerId: "demo-user",
        memberIds: [],
        currentPhase: "Iteration 3",
        createdAt: "2026-08-30T09:00:00Z",
        updatedAt: "2026-11-20T14:15:00Z",
      },
    ],
    approvals: [
      {
        id: "ap-1",
        title: "Functional requirements, draft 3",
        kind: "Requirements",
        projectName: "Clinic Appointment Portal",
        requestedBy: "Requirements Agent",
        requestedAtLabel: "2 hours ago",
      },
      {
        id: "ap-2",
        title: "Decision record: queue-based stock updates",
        kind: "Architecture",
        projectName: "Warehouse Inventory Tracker",
        requestedBy: "Architecture Agent",
        requestedAtLabel: "Yesterday",
      },
      {
        id: "ap-3",
        title: "Unit test plan for sensor module",
        kind: "Test plan",
        projectName: "Smart Meter Firmware",
        requestedBy: "Testing Agent",
        requestedAtLabel: "2 days ago",
      },
    ],
    activity: [
      {
        id: "ac-1",
        agent: "Requirements Agent",
        action: "Drafting user stories for sprint 2",
        projectName: "Clinic Appointment Portal",
        status: "running",
        timeLabel: "Now",
      },
      {
        id: "ac-2",
        agent: "Architecture Agent",
        action: "Waiting for review of decision record",
        projectName: "Warehouse Inventory Tracker",
        status: "waiting",
        timeLabel: "Yesterday",
      },
      {
        id: "ac-3",
        agent: "Documentation Agent",
        action: "Updated the interface specification",
        projectName: "Smart Meter Firmware",
        status: "completed",
        timeLabel: "2 days ago",
      },
      {
        id: "ac-4",
        agent: "Review Agent",
        action: "Completed review of the RSVP module",
        projectName: "Campus Events App",
        status: "completed",
        timeLabel: "5 days ago",
      },
    ],
  };
}
