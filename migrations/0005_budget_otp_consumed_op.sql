-- Exclusive winning operation link for atomic OTP confirmation

ALTER TABLE budget_otp_challenges ADD COLUMN consumed_op_id TEXT;
