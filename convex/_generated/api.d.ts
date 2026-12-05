/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as academicCalendars from "../academicCalendars.js";
import type * as admin from "../admin.js";
import type * as authActions from "../authActions.js";
import type * as authInternal from "../authInternal.js";
import type * as blocks from "../blocks.js";
import type * as busNetworks from "../busNetworks.js";
import type * as classrooms from "../classrooms.js";
import type * as comments from "../comments.js";
import type * as courseCatalog from "../courseCatalog.js";
import type * as crons from "../crons.js";
import type * as devSeed from "../devSeed.js";
import type * as eventAttendance from "../eventAttendance.js";
import type * as events from "../events.js";
import type * as gradeSchemes from "../gradeSchemes.js";
import type * as health from "../health.js";
import type * as http from "../http.js";
import type * as lib_attachmentRules from "../lib/attachmentRules.js";
import type * as lib_attendance from "../lib/attendance.js";
import type * as lib_auth from "../lib/auth.js";
import type * as lib_cagr from "../lib/cagr.js";
import type * as lib_campus from "../lib/campus.js";
import type * as lib_community from "../lib/community.js";
import type * as lib_health from "../lib/health.js";
import type * as lib_linkSafety from "../lib/linkSafety.js";
import type * as lib_links from "../lib/links.js";
import type * as lib_markdown from "../lib/markdown.js";
import type * as lib_markdownParse from "../lib/markdownParse.js";
import type * as lib_maskedInsults from "../lib/maskedInsults.js";
import type * as lib_pushDevices from "../lib/pushDevices.js";
import type * as lib_pushMessages from "../lib/pushMessages.js";
import type * as lib_rateLimit from "../lib/rateLimit.js";
import type * as lib_sameData from "../lib/sameData.js";
import type * as lib_uploads from "../lib/uploads.js";
import type * as lib_urls from "../lib/urls.js";
import type * as lib_verifyAttachment from "../lib/verifyAttachment.js";
import type * as menus from "../menus.js";
import type * as moderation from "../moderation.js";
import type * as notifications from "../notifications.js";
import type * as posts from "../posts.js";
import type * as push from "../push.js";
import type * as reports from "../reports.js";
import type * as semesterCleanup from "../semesterCleanup.js";
import type * as uploads from "../uploads.js";
import type * as users from "../users.js";
import type * as validators from "../validators.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  academicCalendars: typeof academicCalendars;
  admin: typeof admin;
  authActions: typeof authActions;
  authInternal: typeof authInternal;
  blocks: typeof blocks;
  busNetworks: typeof busNetworks;
  classrooms: typeof classrooms;
  comments: typeof comments;
  courseCatalog: typeof courseCatalog;
  crons: typeof crons;
  devSeed: typeof devSeed;
  eventAttendance: typeof eventAttendance;
  events: typeof events;
  gradeSchemes: typeof gradeSchemes;
  health: typeof health;
  http: typeof http;
  "lib/attachmentRules": typeof lib_attachmentRules;
  "lib/attendance": typeof lib_attendance;
  "lib/auth": typeof lib_auth;
  "lib/cagr": typeof lib_cagr;
  "lib/campus": typeof lib_campus;
  "lib/community": typeof lib_community;
  "lib/health": typeof lib_health;
  "lib/linkSafety": typeof lib_linkSafety;
  "lib/links": typeof lib_links;
  "lib/markdown": typeof lib_markdown;
  "lib/markdownParse": typeof lib_markdownParse;
  "lib/maskedInsults": typeof lib_maskedInsults;
  "lib/pushDevices": typeof lib_pushDevices;
  "lib/pushMessages": typeof lib_pushMessages;
  "lib/rateLimit": typeof lib_rateLimit;
  "lib/sameData": typeof lib_sameData;
  "lib/uploads": typeof lib_uploads;
  "lib/urls": typeof lib_urls;
  "lib/verifyAttachment": typeof lib_verifyAttachment;
  menus: typeof menus;
  moderation: typeof moderation;
  notifications: typeof notifications;
  posts: typeof posts;
  push: typeof push;
  reports: typeof reports;
  semesterCleanup: typeof semesterCleanup;
  uploads: typeof uploads;
  users: typeof users;
  validators: typeof validators;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
