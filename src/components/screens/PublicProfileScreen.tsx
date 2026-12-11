import React from 'react';
import { PublicCreatorChannel } from '../ui/PublicProfileModal';
import type { Book } from '../../types';

interface PublicProfileScreenProps {
  profileKey: string;
  onSelectBook: (book: Book) => void;
  onBack: () => void;
}

export const PublicProfileScreen: React.FC<PublicProfileScreenProps> = ({
  profileKey,
  onSelectBook,
  onBack,
}) => {
  return (
    <div className="w-full min-w-0 max-w-4xl mx-auto px-3 sm:px-6 pt-5 sm:pt-8 pb-24 sm:pb-16">
      <PublicCreatorChannel
        profileKey={profileKey}
        mode="page"
        onBack={onBack}
        onSelectBook={onSelectBook}
      />
    </div>
  );
};
