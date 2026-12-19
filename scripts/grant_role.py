"""Run locally as a trusted deployment administrator after the user registers."""

import argparse
from backend.app import db

args = argparse.ArgumentParser()
args.add_argument("email")
args.add_argument("role", choices=["operator", "admin", "driver"])
p = args.parse_args()
with db.write() as conn:
    target = db.users.c.email == p.email.lower()
    user = conn.scalar(db.select(db.users.c.id).where(target))
    if not user or p.email.endswith("@demo.local"):
        raise SystemExit("Unknown or reserved account")
    conn.execute(db.users.update().where(target).values(role=p.role))
    conn.execute(db.tokens.delete().where(db.tokens.c.uid == user))
    conn.execute(
        db.meta.tables["audit_logs"].insert().values(uid=user, data={"role": p.role})
    )
    print("Updated. Sign in again.")
