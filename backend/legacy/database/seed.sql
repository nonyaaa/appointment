INSERT INTO facilities (name, description) VALUES
  ('Health & Wellness', 'Clinics, therapy and wellness centers'),
  ('Beauty & Personal Care', 'Salons, spas and grooming'),
  ('Fitness & Training', 'Gyms, studios and coaching');

INSERT INTO organizations (facility_id, name, description, location, rating) VALUES
  (1, 'Downtown Wellness Clinic', 'Primary care and therapy appointments.', '12 Main St', 4.8),
  (1, 'City Physio Studio', 'Physiotherapy and rehab sessions.', '45 River Rd', 4.7),
  (2, 'Glow Beauty Salon', 'Hair, skin and nail services.', '8 Market Ave', 4.9),
  (2, 'Serenity Spa', 'Massage and relaxation treatments.', '22 Park Lane', 4.6),
  (3, 'Peak Fitness Studio', 'Personal training and classes.', '9 Gym St', 4.8),
  (3, 'Zen Yoga Collective', 'Yoga and mindfulness sessions.', '3 Hill Rd', 4.7);

INSERT INTO services (organization_id, name, description, duration_min, price_cents) VALUES
  ((SELECT id FROM organizations WHERE name='Downtown Wellness Clinic'), 'Initial consultation', 'First visit. We go through your history and goals.', 45, 6000),
  ((SELECT id FROM organizations WHERE name='Downtown Wellness Clinic'), 'Follow-up visit', 'A shorter check-in for existing clients.', 30, 4000),
  ((SELECT id FROM organizations WHERE name='City Physio Studio'), 'Extended session', 'A full hour for in-depth work.', 60, 8500),
  ((SELECT id FROM organizations WHERE name='Glow Beauty Salon'), 'Hair styling', 'Cut and style appointment.', 60, 5000),
  ((SELECT id FROM organizations WHERE name='Serenity Spa'), 'Relaxation massage', '60-minute full body massage.', 60, 7000),
  ((SELECT id FROM organizations WHERE name='Peak Fitness Studio'), 'Personal training', 'One-on-one training session.', 45, 6500),
  ((SELECT id FROM organizations WHERE name='Zen Yoga Collective'), 'Yoga class', 'Guided group yoga session.', 60, 2500);