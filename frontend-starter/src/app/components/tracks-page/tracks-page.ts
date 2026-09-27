import {
  Component,
  ElementRef,
  inject,
  OnDestroy,
  signal,
  ViewChild,
} from '@angular/core';
import { HttpErrorResponse, HttpEventType } from '@angular/common/http';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { Track } from '../../shared/models/track.model';
import { TrackService } from '../../shared/services/track.service';

@Component({
  imports: [ReactiveFormsModule],
  templateUrl: './tracks-page.html',
  styleUrl: './tracks-page.css',
})
export class TracksPageComponent implements OnDestroy {
  private readonly service = inject(TrackService);

  @ViewChild('audioInput') private audioInput?: ElementRef<HTMLInputElement>;

  readonly tracks = signal<Track[]>([]);
  readonly page = signal(1);
  readonly pages = signal(1);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly uploading = signal(false);
  readonly uploadProgress = signal(0);
  readonly uploadError = signal('');
  readonly uploadSuccess = signal('');
  readonly audioUrl = signal('');
  readonly currentTrack = signal<Track | null>(null);
  readonly audioLoading = signal(false);
  readonly audioError = signal('');
  readonly title = new FormControl('', { nonNullable: true });
  file?: File;

  private playbackRequest = 0;
  private readonly maxFileSize = 25 * 1024 * 1024;
  private readonly allowedAudioTypes = new Set([
    'audio/mpeg',
    'audio/wav',
    'audio/x-wav',
    'audio/ogg',
    'audio/mp4',
    'audio/x-m4a',
  ]);

  constructor() {
    this.load();
  }

  choose(event: Event): void {
    this.file = (event.target as HTMLInputElement).files?.[0];
    this.uploadError.set('');
    this.uploadSuccess.set('');
    console.debug('[TracksPage] Fichier sélectionné', this.file?.name);
  }

  load(): void {
    this.loading.set(true);
    this.error.set('');
    this.service.list(this.page(), 5).subscribe({
      next: (response) => {
        console.debug('[TracksPage] Pistes chargées', response.items.length);
        this.tracks.set(response.items);
        this.pages.set(response.pages);
        this.loading.set(false);
      },
      error: (error: HttpErrorResponse) => {
        console.error('[TracksPage] Chargement impossible', error);
        this.error.set(error.error?.message || 'Unable to load your tracks.');
        this.loading.set(false);
      },
    });
  }

  go(targetPage: number): void {
    if (
      targetPage < 1 ||
      targetPage > this.pages() ||
      targetPage === this.page() ||
      this.loading()
    ) {
      return;
    }

    this.page.set(targetPage);
    this.load();
  }

  upload(): void {
    this.uploadError.set('');
    this.uploadSuccess.set('');

    if (this.uploading()) {
      return;
    }

    const file = this.file;
    if (!file) {
      this.uploadError.set('Veuillez sélectionner un fichier audio.');
      return;
    }

    if (file.size > this.maxFileSize) {
      this.uploadError.set('Le fichier doit faire au maximum 25 Mo.');
      return;
    }

    if (!this.allowedAudioTypes.has(file.type)) {
      this.uploadError.set('Ce format audio n’est pas accepté.');
      return;
    }

    this.uploading.set(true);
    this.uploadProgress.set(0);
    this.service.upload(file, this.title.value || file.name).subscribe({
      next: (event) => {
        if (event.type === HttpEventType.UploadProgress) {
          if (event.total) {
            this.uploadProgress.set(
              Math.round((event.loaded / event.total) * 100),
            );
          }
          return;
        }

        if (event.type === HttpEventType.Response && event.body) {
          const track = event.body;
          console.debug('[TracksPage] Piste envoyée', track.id);
          this.title.setValue('');
          this.file = undefined;
          if (this.audioInput) {
            this.audioInput.nativeElement.value = '';
          }
          this.uploadProgress.set(100);
          this.uploadSuccess.set('Piste envoyée avec succès.');
          this.page.set(1);
          this.uploading.set(false);
          this.load();
        }
      },
      error: (error: HttpErrorResponse) => {
        console.error('[TracksPage] Envoi impossible', error);
        this.uploadError.set(
          error.error?.message || 'Impossible d’envoyer la piste.',
        );
        this.uploadProgress.set(0);
        this.uploading.set(false);
      },
    });
  }

  play(track: Track): void {
    const requestId = ++this.playbackRequest;
    this.audioLoading.set(true);
    this.audioError.set('');

    this.service.audio(track.id).subscribe({
      next: (blob) => {
        if (requestId !== this.playbackRequest) {
          return;
        }

        console.debug('[TracksPage] Audio chargé', track.id);
        const previousUrl = this.audioUrl();
        if (previousUrl) URL.revokeObjectURL(previousUrl);
        this.currentTrack.set(track);
        this.audioUrl.set(URL.createObjectURL(blob));
        this.audioLoading.set(false);
      },
      error: (error: HttpErrorResponse) => {
        if (requestId !== this.playbackRequest) {
          return;
        }

        console.error('[TracksPage] Lecture impossible', error);
        this.audioError.set(
          error.error?.message || 'Impossible de charger cet audio.',
        );
        this.audioLoading.set(false);
      },
    });
  }

  onAudioError(): void {
    this.audioError.set('Le navigateur ne peut pas lire cet audio.');
  }

  formatSize(bytes: number): string {
    if (bytes < 1024) {
      return `${bytes} B`;
    }

    const units = ['KB', 'MB', 'GB'];
    let value = bytes / 1024;
    let unitIndex = 0;

    while (value >= 1024 && unitIndex < units.length - 1) {
      value /= 1024;
      unitIndex++;
    }

    return `${value.toFixed(value >= 10 ? 0 : 1)} ${units[unitIndex]}`;
  }

  formatDate(date: string): string {
    return new Intl.DateTimeFormat('en', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(date));
  }

  ngOnDestroy(): void {
    this.playbackRequest++;
    const url = this.audioUrl();
    if (url) URL.revokeObjectURL(url);
  }
}
