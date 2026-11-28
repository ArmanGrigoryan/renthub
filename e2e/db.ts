import "dotenv/config";
import pg from "pg";

const connect = async () => {
  const c = new pg.Client({ connectionString: process.env.DIRECT_URL ?? process.env.DATABASE_URL });
  await c.connect();
  return c;
};

/** Removes the equipment, units, reservations, blocks and customers an e2e run created. */
export async function cleanup(unitPrefix: string, emailDomain: string) {
  const c = await connect();
  try {
    const units = (await c.query(`select id, "equipmentId" from "Unit" where code like $1`, [`${unitPrefix}%`])).rows;
    const uids = units.map((u) => u.id);
    await c.query(`delete from "Reservation" where "unitId" = any($1)`, [uids]);
    await c.query(`delete from "MaintenanceBlock" where "unitId" = any($1)`, [uids]);
    await c.query(`delete from "Customer" where email like $1`, [`%${emailDomain}`]);
    await c.query(`delete from "Equipment" where id = any($1)`, [units.map((u) => u.equipmentId)]);
  } finally {
    await c.end();
  }
}

/** Moves a reservation in time (as if days had passed): offsets are in days from today (UTC). */
export async function shiftReservation(token: string, startOffset: number, endOffset: number) {
  const c = await connect();
  try {
    await c.query(
      `update "Reservation" set "startDate" = ((now() at time zone 'utc')::date + $2::int), "endDate" = ((now() at time zone 'utc')::date + $3::int) where token = $1`,
      [token, startOffset, endOffset],
    );
  } finally {
    await c.end();
  }
}
