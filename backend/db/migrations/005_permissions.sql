-- The owner can switch off an admin's right to add and change services. Everyone starts with the right.
ALTER TABLE users ADD COLUMN can_manage_services BOOLEAN NOT NULL DEFAULT TRUE;

-- The owner is never given bookings by the app. Bookings for services the owner posted go to the admins instead.
UPDATE staff SET active = FALSE WHERE user_id IN (SELECT id FROM users WHERE role = 'OWNER');
INSERT INTO staff_services (staff_id, service_id)
  SELECT st.id, sv.id
    FROM staff st
    JOIN users su ON su.id = st.user_id AND su.role = 'ADMIN'
    CROSS JOIN services sv
    JOIN users cu ON cu.id = sv.created_by AND cu.role = 'OWNER'
  ON CONFLICT DO NOTHING;
