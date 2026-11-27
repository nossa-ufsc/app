import { internalMutation, query } from './_generated/server';
import { v } from 'convex/values';
import {
  academicCalendarDayValidator,
  academicCalendarSourceValidator,
  campusValidator,
} from './validators';
import { sameData } from './lib/sameData';

export const getBySemesterAndCampus = query({
  args: {
    semester: v.string(),
    campus: campusValidator,
  },
  handler: async (ctx, args) => {
    const doc = await ctx.db
      .query('academicCalendars')
      .withIndex('by_semester_campus', (q) =>
        q.eq('semester', args.semester).eq('campus', args.campus)
      )
      .unique();

    if (!doc) return null;

    return {
      semester: doc.semester,
      campus: doc.campus,
      startDate: doc.startDate,
      endDate: doc.endDate,
      weeks: doc.weeks,
      recoveryStart: doc.recoveryStart,
      recoveryEnd: doc.recoveryEnd,
      recessStart: doc.recessStart,
      classDaysByWeekday: doc.classDaysByWeekday,
      totalClassDays: doc.totalClassDays,
      holidays: doc.holidays,
      nonClassDays: doc.nonClassDays,
      enrollmentResultDate: doc.enrollmentResultDate ?? null,
      source: doc.source,
    };
  },
});

export const upsertFromPipeline = internalMutation({
  args: {
    semester: v.string(),
    campus: campusValidator,
    startDate: v.string(),
    endDate: v.string(),
    weeks: v.number(),
    recoveryStart: v.union(v.string(), v.null()),
    recoveryEnd: v.union(v.string(), v.null()),
    recessStart: v.string(),
    classDaysByWeekday: v.array(v.number()),
    totalClassDays: v.number(),
    holidays: v.array(academicCalendarDayValidator),
    nonClassDays: v.array(academicCalendarDayValidator),
    enrollmentResultDate: v.optional(v.union(v.string(), v.null())),
    source: academicCalendarSourceValidator,
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query('academicCalendars')
      .withIndex('by_semester_campus', (q) =>
        q.eq('semester', args.semester).eq('campus', args.campus)
      )
      .unique();

    const now = Date.now();
    if (existing) {
      const { _id, _creationTime, updatedAt, ...current } = existing;
      if (!sameData(current, args, ['fetchedAt'])) {
        await ctx.db.patch(existing._id, { ...args, updatedAt: now });
      }
      return existing._id;
    }

    return await ctx.db.insert('academicCalendars', {
      ...args,
      updatedAt: now,
    });
  },
});
