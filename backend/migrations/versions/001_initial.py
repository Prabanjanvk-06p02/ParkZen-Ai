from alembic import op
from backend.app.db import meta

revision = "001"
down_revision = None


def upgrade():
    c = op.get_bind()
    meta.create_all(c)
    if c.dialect.name == "postgresql":
        op.execute("CREATE EXTENSION IF NOT EXISTS postgis")
        op.execute(
            "CREATE INDEX IF NOT EXISTS hub_location ON parking_hubs USING gist (ST_SetSRID(ST_MakePoint(lng,lat),4326))"
        )
        op.execute(
            "CREATE INDEX IF NOT EXISTS zone_location ON congestion_zones USING gist (ST_GeomFromGeoJSON((data->'geometry')::text))"
        )


def downgrade():
    meta.drop_all(op.get_bind())
