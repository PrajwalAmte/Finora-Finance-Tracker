import type React from 'react';

export const Logo: React.FC<{ size: number }> = ({ size }) => (
  <img src="icons/icon-192.png" alt="" className="rounded-[22%]" style={{ width: size, height: size }} />
);
