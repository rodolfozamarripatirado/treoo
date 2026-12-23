import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { ctx, type Ctx } from '../auth/context.js';
import { material, materialGroup } from '../db/schema.js';
import { getManagedGroup } from '../lib/access.js';
import { notFound } from '../lib/errors.js';
import { parse, reqText, uuidParam } from '../lib/validate.js';

interface Use extends Record<string, unknown> { materialId: string; groupId: string; groupName: string; usedOn: string; shared: boolean }

/** The teacher's own sheets: which groups used them and whether their students can open them. */
export const libraryRoutes: FastifyPluginAsync = async (app) => {
  const { db } = app.svc;

  const mine = async (c: Ctx, id: string) => {
    const [m] = await db.select().from(material).where(and(eq(material.id, id), eq(material.academyId, c.academyId), eq(material.ownerId, c.userId), isNull(material.archivedAt)));
    if (!m) throw notFound('Material');
    return m;
  };

  /** Uses come from what the teacher gave directly and from the classes already taught with a lesson built on the sheet. */
  const uses = async (c: Ctx, id?: string) => (await db.execute<Use>(sql`
    select u.material_id as "materialId", u.group_id as "groupId", g.name as "groupName", max(u.used_on)::text as "usedOn", bool_or(u.shared) as shared
    from (
      select mg.material_id, mg.group_id, mg.used_on, mg.shared from treoo.material_group mg where mg.academy_id = ${c.academyId}
      union all
      select coalesce((s.published_snapshot->'material'->>'id')::uuid, l.material_id), s.group_id, s.scheduled_on, (s.published_at is not null and s.share_material = 1 and s.published_snapshot->'material'->>'id' is not null)
      from treoo.class_session s left join treoo.lesson l on l.id = s.lesson_id
      where s.academy_id = ${c.academyId} and s.status = 'delivered' and coalesce(s.published_snapshot->'material'->>'id', l.material_id::text) is not null
    ) u join treoo.material m on m.id = u.material_id join treoo.student_group g on g.id = u.group_id
    where m.owner_id = ${c.userId} and m.academy_id = ${c.academyId} ${id ? sql`and m.id = ${id}` : sql``}
    group by 1, 2, 3 order by 4 desc`)).rows;

  const view = (m: typeof material.$inferSelect, all: Use[]) => ({
    id: m.id, title: m.title, source: m.source, createdAt: m.createdAt, hasOriginal: !!m.storageKey, isImage: !!m.mimeType?.startsWith('image/'), mimeType: m.mimeType,
    text: m.storageKey ? null : m.extractedText ?? m.sourceText,
    groups: all.filter((u) => u.materialId === m.id).map(({ materialId: _m, ...u }) => u),
  });

  app.get('/', async (req) => {
    const c = ctx(req, 'teacher', 'admin');
    const rows = await db.select().from(material).where(and(eq(material.academyId, c.academyId), eq(material.ownerId, c.userId), isNull(material.archivedAt))).orderBy(desc(material.createdAt)).limit(200);
    const all = await uses(c);
    return rows.map((m) => view(m, all));
  });

  app.get('/:id', async (req) => {
    const c = ctx(req, 'teacher', 'admin');
    const { id } = parse(uuidParam, req.params);
    return view(await mine(c, id), await uses(c, id));
  });

  app.put('/:id/title', async (req) => {
    const c = ctx(req, 'teacher', 'admin');
    const { id } = parse(uuidParam, req.params);
    await mine(c, id);
    const { title } = parse(z.object({ title: reqText(200, 'Name') }), req.body);
    const [m] = await db.update(material).set({ title, updatedAt: new Date() }).where(eq(material.id, id)).returning();
    return view(m!, await uses(c, id));
  });

  /** Gives the sheet to a group, or takes it back. The record of having used it stays. */
  app.put('/:id/groups/:groupId', async (req) => {
    const c = ctx(req, 'teacher', 'admin');
    const { id, groupId } = parse(z.object({ id: z.string().uuid(), groupId: z.string().uuid() }), req.params);
    const { shared, usedOn } = parse(z.object({ shared: z.boolean(), usedOn: z.iso.date().optional() }), req.body);
    const m = await mine(c, id);
    await getManagedGroup(db, c, groupId);
    const day = usedOn ?? new Date().toISOString().slice(0, 10);
    await db.transaction(async (tx) => {
      if (shared) {
        await tx.insert(materialGroup).values({ academyId: c.academyId, materialId: id, groupId, usedOn: day, shared })
          .onConflictDoUpdate({ target: [materialGroup.materialId, materialGroup.groupId], set: { shared, usedOn: day, updatedAt: new Date() } });
      } else {
        await tx.update(materialGroup).set({ shared, updatedAt: new Date() }).where(and(eq(materialGroup.materialId, id), eq(materialGroup.groupId, groupId)));
        // It may also reach students through a class; taking it back must close that door too.
        await tx.execute(sql`update treoo.class_session set share_material = 0 where academy_id = ${c.academyId} and group_id = ${groupId} and published_snapshot->'material'->>'id' = ${id}`);
      }
    });
    return view(m, await uses(c, id));
  });

  /** Leaves the library and stops being given directly. Classes already published keep the sheet they showed. */
  app.delete('/:id', async (req) => {
    const c = ctx(req, 'teacher', 'admin');
    const { id } = parse(uuidParam, req.params);
    await mine(c, id);
    await db.transaction(async (tx) => {
      await tx.update(material).set({ archivedAt: new Date() }).where(eq(material.id, id));
      await tx.update(materialGroup).set({ shared: false, updatedAt: new Date() }).where(eq(materialGroup.materialId, id));
    });
    return { ok: true };
  });
};
